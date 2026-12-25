-- ==============================================================================
-- Bộ báo Telegram: hẹn giờ gọi web, nhớ đang nối với ai và tin nào đã gửi.
-- Mã bí mật được tạo ngay trong cơ sở dữ liệu, chỉ đi kèm lời gọi từ đây sang web (HTTPS). Không nằm trong repo,
-- không nằm trên Vercel. Bảng ở schema private: khoá công khai (anon) không đọc hay sửa trực tiếp được.
-- Chạy được nhiều lần (idempotent). Không đụng tới bảng nào khác.
--
-- Tạm dừng:  SELECT cron.unschedule('yourfin-alerts');
-- Nối lại với tài khoản Telegram khác:  UPDATE private.alert_state SET chat_id = NULL, linked_at = NULL;
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.alert_state (
    id           boolean PRIMARY KEY DEFAULT true CHECK (id),
    tick_secret  text NOT NULL DEFAULT encode(extensions.gen_random_bytes(32), 'hex'),
    chat_id      bigint,
    chat_name    text NOT NULL DEFAULT '',
    linked_at    timestamptz,
    last_open_at timestamptz
);
INSERT INTO private.alert_state DEFAULT VALUES ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS private.alert_log (
    key     text PRIMARY KEY,
    sent_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE private.alert_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.alert_log   ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.alert_check(p_secret text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM private.alert_state WHERE tick_secret = p_secret) THEN
        RAISE EXCEPTION 'Sai mã bí mật' USING ERRCODE = '42501';
    END IF;
END $$;

-- Mở một lượt: sai mã trả về NULL; lượt trước mới mở dưới 20 giây thì báo bận
CREATE OR REPLACE FUNCTION public.alert_open(p_secret text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE s private.alert_state;
BEGIN
    SELECT * INTO s FROM private.alert_state WHERE tick_secret = p_secret FOR UPDATE;
    IF NOT FOUND THEN RETURN NULL; END IF;
    IF s.last_open_at > now() - interval '20 seconds' THEN
        RETURN jsonb_build_object('busy', true, 'chat_id', s.chat_id, 'linked_at', s.linked_at);
    END IF;
    -- Phải có WHERE: Supabase chặn UPDATE không điều kiện khi gọi qua API
    UPDATE private.alert_state SET last_open_at = now() WHERE id;
    DELETE FROM private.alert_log WHERE sent_at < now() - interval '400 days';
    RETURN jsonb_build_object('busy', false, 'chat_id', s.chat_id, 'linked_at', s.linked_at);
END $$;

-- Giữ chỗ khoá chưa gửi, trả về những khoá vừa giữ được
CREATE OR REPLACE FUNCTION public.alert_claim(p_secret text, p_keys text[]) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE fresh text[];
BEGIN
    PERFORM private.alert_check(p_secret);
    WITH ins AS (
        INSERT INTO private.alert_log (key) SELECT DISTINCT unnest(p_keys) ON CONFLICT DO NOTHING RETURNING key
    )
    SELECT coalesce(array_agg(key), '{}') INTO fresh FROM ins;
    RETURN fresh;
END $$;

CREATE OR REPLACE FUNCTION public.alert_release(p_secret text, p_keys text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.alert_check(p_secret);
    DELETE FROM private.alert_log WHERE key = ANY (p_keys);
END $$;

-- Người đầu tiên bấm Start là chủ; đã nối rồi thì không ai chiếm được nữa
CREATE OR REPLACE FUNCTION public.alert_link(p_secret text, p_chat_id bigint, p_name text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    PERFORM private.alert_check(p_secret);
    UPDATE private.alert_state SET chat_id = p_chat_id, chat_name = coalesce(p_name, ''), linked_at = now() WHERE chat_id IS NULL;
    RETURN FOUND;
END $$;

-- Mỗi phút trong phiên; ngoài phiên 15 phút một lần (sự kiện, tin, lệnh mới ghi). Chưa nối thì mỗi phút để bấm Start là nối ngay.
CREATE OR REPLACE FUNCTION private.alert_tick() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    s   private.alert_state;
    vn  timestamp := now() AT TIME ZONE 'Asia/Ho_Chi_Minh';
    m   int := extract(hour FROM vn)::int * 60 + extract(minute FROM vn)::int;
BEGIN
    SELECT * INTO s FROM private.alert_state;
    IF s.chat_id IS NOT NULL
       AND NOT (extract(isodow FROM vn) <= 5 AND (m BETWEEN 540 AND 690 OR m BETWEEN 780 AND 910))
       AND m % 15 <> 0 THEN
        RETURN;
    END IF;
    PERFORM net.http_get(
        url := 'https://yourfin-vn.vercel.app/api/cron/alerts',
        headers := jsonb_build_object('x-alert-secret', s.tick_secret),
        timeout_milliseconds := 30000
    );
END $$;

REVOKE ALL ON FUNCTION private.alert_check(text), private.alert_tick() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.alert_open(text), public.alert_claim(text, text[]), public.alert_release(text, text[]),
    public.alert_link(text, bigint, text) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.alert_open(text), public.alert_claim(text, text[]), public.alert_release(text, text[]),
    public.alert_link(text, bigint, text) TO anon;

-- 0–14 giờ UTC = 7:00–21:59 giờ Việt Nam
SELECT cron.schedule('yourfin-alerts', '* 0-14 * * *', 'SELECT private.alert_tick()');
SELECT cron.schedule('yourfin-alerts-cleanup', '0 17 * * 0', $$DELETE FROM cron.job_run_details WHERE end_time < now() - interval '7 days'$$);

NOTIFY pgrst, 'reload schema';
