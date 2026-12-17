-- ==============================================================================
-- Nhật ký giao dịch: lịch sử dời cắt lỗ (về hoà vốn, khoá lời, bám đỉnh…).
-- Mỗi dòng là một lần dời: từ mức cũ sang mức mới, ngày dời và lý do.
-- Mở cho mọi người như các bảng nhật ký khác (xem 20261214130000_open_trading_journal.sql).
-- Chạy được nhiều lần (idempotent). Đơn vị giá: nghìn đồng/CP.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.journal_stop_moves (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
    symbol     text NOT NULL CHECK (symbol ~ '^[A-Z0-9]{3,10}$'),
    move_date  date NOT NULL,
    from_stop  numeric(14, 4) CHECK (from_stop > 0),
    to_stop    numeric(14, 4) NOT NULL CHECK (to_stop > 0),
    reason     text NOT NULL DEFAULT '',
    note       text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_journal_stop_moves_user ON public.journal_stop_moves (user_id, symbol, move_date);

ALTER TABLE public.journal_stop_moves ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.journal_stop_moves TO anon, authenticated;

DROP POLICY IF EXISTS "open journal_stop_moves" ON public.journal_stop_moves;
CREATE POLICY "open journal_stop_moves" ON public.journal_stop_moves FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
