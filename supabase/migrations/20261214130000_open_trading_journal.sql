-- ==============================================================================
-- Nhật ký giao dịch dùng KHÔNG CẦN ĐĂNG NHẬP (chủ app chọn, 14/12/2026).
-- Hệ quả đã biết: ai mở được trang web (hoặc có khoá công khai) đều đọc, sửa, xoá được nhật ký.
-- Muốn khoá lại: thu hồi quyền của anon và tạo lại policy theo auth.uid() như file 20261214_create_trading_journal.sql.
-- ==============================================================================

ALTER TABLE public.journal_trades    DROP CONSTRAINT IF EXISTS journal_trades_user_id_fkey;
ALTER TABLE public.journal_cashflows DROP CONSTRAINT IF EXISTS journal_cashflows_user_id_fkey;
ALTER TABLE public.journal_plans     DROP CONSTRAINT IF EXISTS journal_plans_user_id_fkey;

-- Một chủ sở hữu duy nhất
ALTER TABLE public.journal_trades    ALTER COLUMN user_id SET DEFAULT '00000000-0000-0000-0000-000000000000';
ALTER TABLE public.journal_cashflows ALTER COLUMN user_id SET DEFAULT '00000000-0000-0000-0000-000000000000';
ALTER TABLE public.journal_plans     ALTER COLUMN user_id SET DEFAULT '00000000-0000-0000-0000-000000000000';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.journal_trades, public.journal_cashflows, public.journal_plans TO anon, authenticated;

DROP POLICY IF EXISTS "own journal_trades" ON public.journal_trades;
DROP POLICY IF EXISTS "open journal_trades" ON public.journal_trades;
CREATE POLICY "open journal_trades" ON public.journal_trades FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "own journal_cashflows" ON public.journal_cashflows;
DROP POLICY IF EXISTS "open journal_cashflows" ON public.journal_cashflows;
CREATE POLICY "open journal_cashflows" ON public.journal_cashflows FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "own journal_plans" ON public.journal_plans;
DROP POLICY IF EXISTS "open journal_plans" ON public.journal_plans;
CREATE POLICY "open journal_plans" ON public.journal_plans FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
