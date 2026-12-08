-- ============================================================================
--  เพิ่มสิทธิ์ ASCS-Desktop / ASCA-Desktop ในแพ็กเกจ (ลุงพีสั่ง 8 ธ.ค. 2569)
--  ----------------------------------------------------------------------------
--  วิธีใช้ : Supabase Dashboard > SQL Editor > New query > วางทั้งไฟล์ > Run
--            https://supabase.com/dashboard/project/rcaslesvgilknupqmwrp/sql/new
--            รันซ้ำได้ไม่พัง
-- ============================================================================

-- 1. เพิ่ม ascs_desktop + asca_desktop ในแพ็กเกจ Starter / Pro / Company
UPDATE public.access_packages
SET features = features || '{"ascs_desktop":true,"asca_desktop":true}'::jsonb,
    updated_at = now()
WHERE code IN ('starter', 'pro', 'company');

-- 2. อัปเดตฟังก์ชัน _access_core ให้ exempt (admin/โดเมนบริษัท) ได้สิทธิ์ใหม่ด้วย
CREATE OR REPLACE FUNCTION public._access_core(p_email text, p_admin boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    mail   text := lower(trim(coalesce(p_email, '')));
    dom    text := coalesce((select email_domain from public.monitor_settings where id = 1), 'proinventive.co.th');
    a      public.account_access;
    pk     public.access_packages;
    tr     public.access_packages;
    st     text;
    reg    timestamptz;
    ends   date;
    kwp    numeric;
    dev    int;
BEGIN
    SELECT * INTO a FROM public.account_access WHERE email = mail;
    SELECT * INTO tr FROM public.access_packages WHERE code = 'trial';

    IF coalesce(p_admin, false) OR mail LIKE '%@' || dom THEN
        RETURN jsonb_build_object('ok', true, 'state', 'exempt', 'exempt', true, 'email', mail,
                                  'features', '{"ascs":true,"asca":true,"ascs_desktop":true,"asca_desktop":true,"project_plan":true,"check":true,"report":true,"proposal":true,"engineering":true,"submission":true,"sld_dxf":true,"logo":true,"team_share":true}'::jsonb,
                                  'maxKwp', null, 'maxDevices', null, 'package', null);
    END IF;

    IF a.status = 'suspended' THEN
        st := 'suspended';
    ELSIF a.use_package AND a.package_code IS NOT NULL
          AND (a.valid_from IS NULL OR a.valid_from <= current_date)
          AND (a.valid_to   IS NULL OR a.valid_to   >= current_date) THEN
        st := 'active';
        SELECT * INTO pk FROM public.access_packages WHERE code = a.package_code;
        ends := a.valid_to;
    ELSIF a.grace_until IS NOT NULL AND a.grace_until >= current_date THEN
        st := 'grace';
        SELECT * INTO pk FROM public.access_packages WHERE code = 'pro';
        ends := a.grace_until;
    ELSE
        SELECT coalesce(u.email_confirmed_at, u.last_sign_in_at) INTO reg FROM auth.users u WHERE lower(u.email) = mail LIMIT 1;
        ends := (coalesce(reg, now())::date + coalesce(tr.duration_days, 7));
        IF current_date <= ends THEN
            st := 'trial'; pk := tr;
        ELSE
            st := 'expired';
        END IF;
    END IF;

    kwp := coalesce(a.max_kwp_override, pk.max_kwp);
    dev := coalesce(a.max_devices_override, pk.max_devices, 1);
    IF st = 'grace' THEN kwp := coalesce(a.max_kwp_override, null); END IF;

    RETURN jsonb_build_object(
        'ok', true, 'state', st, 'exempt', false, 'email', mail,
        'package', CASE WHEN pk.code IS NULL THEN null ELSE jsonb_build_object('code', pk.code, 'name', pk.name, 'priceBaht', pk.price_baht, 'durationDays', pk.duration_days) END,
        'features', coalesce(pk.features, '{}'::jsonb),
        'maxKwp', kwp, 'maxDevices', dev,
        'validFrom', a.valid_from, 'validTo', CASE WHEN st = 'active' THEN a.valid_to ELSE ends END,
        'graceUntil', a.grace_until, 'status', coalesce(a.status, 'active'), 'suspendReason', coalesce(a.suspend_reason, ''),
        'source', coalesce(a.source, ''), 'lastActive', a.last_active_at,
        'trialStarted', CASE WHEN st = 'trial' THEN reg IS NOT NULL ELSE null END);
END;
$$;
REVOKE ALL ON FUNCTION public._access_core(text, boolean) FROM public, anon, authenticated;
