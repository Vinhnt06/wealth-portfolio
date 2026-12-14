-- ==============================================================================
-- Nhật ký giao dịch: lệnh khớp, nộp/rút vốn, kế hoạch theo mã.
-- Dữ liệu riêng tư: chỉ người đăng nhập đọc/ghi được dòng CỦA CHÍNH MÌNH (RLS). Khách ẩn danh không có quyền gì.
-- Chạy được nhiều lần (idempotent). Không đụng tới bảng nào khác.
-- Đơn vị: price/stop_loss/target = nghìn đồng/CP; fee/tax/amount = đồng.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.journal_trades (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id       uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    symbol        text NOT NULL CHECK (symbol ~ '^[A-Z0-9]{3,10}$'),
    side          text NOT NULL CHECK (side IN ('BUY', 'SELL', 'DIV_CASH', 'DIV_STOCK')),
    trade_date    date NOT NULL,
    quantity      bigint NOT NULL CHECK (quantity > 0),
    price         numeric(14, 4) NOT NULL DEFAULT 0 CHECK (price >= 0),
    fee           numeric(16, 0) NOT NULL DEFAULT 0 CHECK (fee >= 0),
    tax           numeric(16, 0) NOT NULL DEFAULT 0 CHECK (tax >= 0),
    reason        text NOT NULL DEFAULT '',
    setup         text NOT NULL DEFAULT '',
    emotion       text NOT NULL DEFAULT '',
    stop_loss     numeric(14, 4) CHECK (stop_loss > 0),
    target        numeric(14, 4) CHECK (target > 0),
    lesson        text NOT NULL DEFAULT '',
    mistakes      text[] NOT NULL DEFAULT '{}',
    followed_plan boolean,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_journal_trades_user ON public.journal_trades (user_id, symbol, trade_date);

CREATE TABLE IF NOT EXISTS public.journal_cashflows (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    flow_date  date NOT NULL,
    amount     numeric(18, 0) NOT NULL CHECK (amount <> 0),
    note       text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_journal_cashflows_user ON public.journal_cashflows (user_id, flow_date);

CREATE TABLE IF NOT EXISTS public.journal_plans (
    user_id    uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    symbol     text NOT NULL CHECK (symbol ~ '^[A-Z0-9]{3,10}$'),
    stop_loss  numeric(14, 4) CHECK (stop_loss > 0),
    target     numeric(14, 4) CHECK (target > 0),
    note       text NOT NULL DEFAULT '',
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, symbol)
);

ALTER TABLE public.journal_trades    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_cashflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_plans     ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.journal_trades, public.journal_cashflows, public.journal_plans FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.journal_trades, public.journal_cashflows, public.journal_plans TO authenticated;

DROP POLICY IF EXISTS "own journal_trades" ON public.journal_trades;
CREATE POLICY "own journal_trades" ON public.journal_trades FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "own journal_cashflows" ON public.journal_cashflows;
CREATE POLICY "own journal_cashflows" ON public.journal_cashflows FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "own journal_plans" ON public.journal_plans;
CREATE POLICY "own journal_plans" ON public.journal_plans FOR ALL TO authenticated
    USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

-- Cho API nhận ra bảng mới ngay
NOTIFY pgrst, 'reload schema';
