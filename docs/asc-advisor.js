/* ============================================================================
 *  Auto Solar Co-pilot Studio (ASC Studio / ASCS)
 *  Copyright (C) 2024-2569 ProInventive. All rights reserved.
 *
 *  PROPRIETARY AND CONFIDENTIAL
 *  This software is the exclusive property of ProInventive.
 *  Unauthorized copying, reverse engineering, decompilation, or distribution
 *  of this file, in whole or in part, is strictly prohibited.
 *
 *  License : Proprietary -- see EULA at https://proinventive.co.th/asc-eula
 *  Author  : Peerapong (Lungpee) -- ProInventive -- giskku@gmail.com
 * ========================================================================== */
/* ============================================================================
 *  ASC · ตัวตรวจแบบ (ASC Advisor)
 *
 *  แนวคิด
 *  ------------------------------------------------------------
 *  ตรวจแบบด้วยกฎที่เขียนตรงๆ ไม่ใช้โมเดลภาษา ทุกข้อสรุปคำนวณจากตัวเลขในไฟล์
 *  จึงตรวจสอบย้อนกลับได้ ให้ผลเหมือนเดิมทุกครั้ง ทำงานออฟไลน์ และไม่มีวันแต่งตัวเลข
 *
 *  ข้อนี้สำคัญเพราะเอกสารที่ออกไปหาลูกค้ามีผลผูกพัน สิ่งที่ตัวช่วยบอกจึงต้อง
 *  พิสูจน์ได้ทุกบรรทัด ทุกข้อที่รายงานจะแนบตัวเลขที่ใช้ตัดสินมาด้วยเสมอ
 *
 *  กฎทั้งหมดในไฟล์นี้มาจากปัญหาที่เจอจริงในโครงการ ไม่ได้คิดขึ้นลอยๆ
 *
 *  ระดับความสำคัญ
 *    error  ผิดแน่ ต้องแก้ก่อนส่งงาน
 *    warn   ควรตรวจสอบ อาจตั้งใจก็ได้
 *    info   ข้อสังเกต ไม่ใช่ปัญหา
 *    ok     ตรวจแล้วผ่าน แสดงเพื่อยืนยันว่าตรวจครบ
 * ==========================================================================*/

(function (global) {
    'use strict';

    const num = (v, d) => { const n = parseFloat(v); return isFinite(n) ? n : (d === undefined ? null : d); };

    /* ชื่อเล่มมาตรฐานและเลขข้อ อ่านจาก asc-eit.js
       อ่านตอนเรียกใช้ ไม่ใช่ตอนโหลด เพื่อไม่ผูกกับลำดับของแท็กสคริปต์
       ถ้าไฟล์นั้นหาย ยังคืนชื่อเล่มได้ ผลตรวจจึงไม่หายไปทั้งข้อ */
    const eitStd    = () => (global.AscEIT && global.AscEIT.STD) || 'วสท. 022013-25';
    const eitClause = k => (global.AscEIT && global.AscEIT.clause && global.AscEIT.clause[k]) || null;

    /* ── แบตเตอรี่: เลือกไว้จริงหรือยัง และกี่ชุด ────────────────────────────
       หน้าออกแบบเขียนช่อง model เป็น "<ยี่ห้อ> <รุ่น>" เสมอ ถึงยังไม่ได้เลือกก็ได้
       สตริง "- -" ออกมา ซึ่งเป็นค่าจริงในเชิงบูลีน ถ้าเช็คแค่ว่ามีค่าไหมจะนับว่ามีแบตเตอรี่
       ทั้งที่ยังไม่ได้เลือก จึงต้องกรองขีดกลางกับค่าว่างออกด้วย */
    const batPicked = b => {
        const name = String((b && (b.Model_Name || b.model)) || '').replace(/-/g, ' ').trim();
        return name.length > 0;
    };
    /* คืน null เมื่อไฟล์ไม่ได้ระบุจำนวนมาเลย ซึ่งต่างจากระบุว่า 0
       ไฟล์รุ่นเก่าและการเรียกใช้บางเส้นทางไม่มีช่องจำนวน ถ้าเหมาว่าเป็น 0
       จะกลายเป็นข้ามการตรวจความเข้ากันได้เงียบ ๆ ซึ่งอันตรายกว่าเตือนเกิน */
    const batQtyOf = b => {
        const raw = b && (b.qty != null ? b.qty : b.Qty);
        if (raw === undefined || raw === null || raw === '') return null;
        const n = parseFloat(raw);
        return isFinite(n) ? n : null;
    };
    const fmt = (v, d) => (v === null || v === undefined || !isFinite(v)) ? '—' : Number(v).toFixed(d === undefined ? 2 : d);

    /* ── ดึงข้อมูลที่ต้องใช้ออกจากไฟล์ DB2/DB3 ให้อยู่ในรูปเดียวกัน ─────
       รองรับทั้งการเรียกจาก asc_report ที่มี AppState อยู่แล้ว
       และการเรียกด้วยไฟล์ DB2 ดิบๆ จากที่อื่น */
    function normalize(input) {
        const src = input || {};
        const b = src.base_layout_db1 || (src.db2 && src.db2.base_layout_db1) || null;

        if (b) {
            const s1 = b.step1_initialization || {};
            const s2 = b.step2_equipment || {};
            const s3 = b.step3_design_and_layout || {};
            const s4 = b.step4_validation_results || {};
            const s7 = b.step7_simulation_params || {};
            const sim = src.simulation_params_db2 || {};
            return {
                projectName: s1.projectName || '',
                coords: String(s1.coordinates || ''),
                pv: s2.pv || {}, inv1: s2.inv1 || {}, inv2: s2.inv2 || {}, opt: s2.opt || {},
                bat: s2.bat || {},
                industrial: s2.industrial_settings || {},
                polys: s3.roofPolygons || [],
                /* ระบบป้องกันฟ้าผ่าของอาคาร · ไฟล์เก่าไม่มีก้อนนี้ จึงเป็น {} แล้วกฎจะเตือนเอง */
                lps: s3.lightning_protection || {},
                mapFeatures: (b.mapGeoJSON && b.mapGeoJSON.features) || [],
                counts: s4.equipmentCounts || {},
                kwp: num(s4.totalDcCapacity_kWp),
                dcac: num(s4.dcAcRatio),
                strings: s4.stringConfiguration_EIT_Standard || {},
                bom: s4.engineering_and_bom || {},
                losses: sim.losses || {},
                simParams: s7,
                mount: sim.mountingPosition || s3.mountType || '',
                results: src.results || null
            };
        }
        // เรียกจาก asc_report โดยตรง (AppState)
        return {
            projectName: src.projectName || '',
            coords: String(src.coords || ''),
            pv: (src.equipData && src.equipData.pv) || {},
            inv1: (src.equipData && src.equipData.inv1) || {},
            inv2: (src.equipData && src.equipData.inv2) || {},
            opt: (src.equipData && src.equipData.opt) || {},
            bat: (src.equipData && src.equipData.bat) || {},
            industrial: (src.equipData && src.equipData.industrial_settings) || {},
            polys: src.sysPolygons || [],
            mapFeatures: [],
            counts: src.counts || {},
            kwp: num(src.kwp),
            dcac: num(src.dcac),
            strings: src.stringConfig || {},
            bom: src.bomData || {},
            losses: src.losses || {},
            simParams: src.simulationParams || {},
            mount: src.sysMountType || '',
            results: src.results || null
        };
    }

    /* ทิศแบบเข็มทิศ ระยะห่างเชิงมุมที่สั้นที่สุดจากทิศใต้ (180) */
    const offSouth = a => {
        const x = ((num(a, 0) % 360) + 360) % 360;
        return Math.min(Math.abs(x - 180), 360 - Math.abs(x - 180));
    };

    /* ดึงจำนวนแผงต่อสตริงออกจากข้อความอย่าง "INV1 (3 MPPT): 24 แผง"

       ห้ามใช้วิธีลบอักขระที่ไม่ใช่ตัวเลขทิ้งทั้งหมด เพราะจะได้ 1324 จากการต่อ
       เลข 1 กับ 3 กับ 24 เข้าด้วยกัน ซึ่งทำให้การตรวจแรงดันสตริงผิดพลาดร้ายแรง
       ต้องหยิบเฉพาะตัวเลขที่อยู่ติดหน้าคำว่าแผง ซึ่งเป็นค่าที่ต้องการจริง */
    function panelsPerString(text) {
        const s = String(text || '');
        let m = s.match(/(\d+)\s*(?:แผง|panels?|modules?)/i);
        if (m) return parseInt(m[1], 10);
        m = s.match(/(\d+)(?!.*\d)/);            // ไม่มีหน่วยกำกับ ใช้ตัวเลขตัวสุดท้าย
        return m ? parseInt(m[1], 10) : NaN;
    }

    /* ── ชุดกฎ ───────────────────────────────────────────────────────────
       แต่ละกฎคืน finding หนึ่งข้อ หรือ null ถ้าไม่มีข้อมูลพอจะตัดสิน
       การไม่มีข้อมูลพอ ต้องเงียบ ไม่ใช่เดา */
    const RULES = [

    /* ---- ไฟฟ้า ---- */
    {
        id: 'dcac',
        run(d) {
            let r = d.dcac;
            if (r === null) {
                const ac = num(d.inv1.Rated_AC_Output_Power_kW) * num(d.inv1.qty, 1)
                         + num(d.inv2.Rated_AC_Output_Power_kW, 0) * num(d.inv2.qty, 0);
                if (!d.kwp || !ac) return null;
                r = d.kwp / ac;
            }
            const acTotal = num(d.inv1.Rated_AC_Output_Power_kW, 0) * num(d.inv1.qty, 1)
                          + num(d.inv2.Rated_AC_Output_Power_kW, 0) * num(d.inv2.qty, 0);
            const ev = 'DC ' + fmt(d.kwp, 1) + ' kWp ÷ AC ' + fmt(acTotal, 1) + ' kW = ' + fmt(r, 2);
            if (r > 1.4) {
                const need = Math.ceil(d.kwp / 1.3 / Math.max(num(d.inv1.Rated_AC_Output_Power_kW, 1), 1));
                return { level: 'error', title: 'DC/AC สูงเกินไป อินเวอร์เตอร์จะตัดยอดกำลัง',
                    detail: 'อัตราส่วน ' + fmt(r, 2) + ' เกินช่วงที่นิยม 1.1–1.3 มาก พลังงานช่วงกลางวันที่แดดแรงจะถูกตัดทิ้ง และค่า PR จะตกลงชัดเจน',
                    evidence: ev,
                    fix: ['เพิ่มอินเวอร์เตอร์เป็น ' + need + ' ตัว เพื่อให้ DC/AC ลงมาที่ราว 1.3',
                          'หรือลดจำนวนแผงลงเหลือราว ' + fmt(acTotal * 1.3, 0) + ' kWp',
                          'ถ้าตั้งใจให้ตัดยอดกำลังเพื่อประหยัดค่าอินเวอร์เตอร์ ให้ระบุไว้ในรายงานว่าเป็นการเลือกโดยตั้งใจ'],
                    kb: 'dcac-ratio' };
            }
            if (r > 1.3) return { level: 'warn', title: 'DC/AC ค่อนข้างสูง',
                detail: 'อัตราส่วน ' + fmt(r, 2) + ' อยู่เหนือช่วงที่นิยม จะมีการตัดยอดกำลังบ้างในวันที่แดดแรง',
                evidence: ev, fix: ['ตรวจว่าเป็นการเลือกโดยตั้งใจหรือไม่'], kb: 'dcac-ratio' };
            if (r < 0.9) return { level: 'warn', title: 'DC/AC ต่ำ อินเวอร์เตอร์ใหญ่เกินความจำเป็น',
                detail: 'อัตราส่วน ' + fmt(r, 2) + ' แปลว่าลงทุนค่าอินเวอร์เตอร์เกินกว่าที่แผงจะใช้ได้',
                evidence: ev, fix: ['ลดขนาดหรือจำนวนอินเวอร์เตอร์', 'หรือเพิ่มแผงถ้าพื้นที่ยังเหลือ'], kb: 'dcac-ratio' };
            return { level: 'ok', title: 'DC/AC อยู่ในเกณฑ์', detail: 'อัตราส่วน ' + fmt(r, 2), evidence: ev, kb: 'dcac-ratio' };
        }
    },

    {
        id: 'voc-cold',
        run(d) {
            const voc = num(d.pv.Voc_V), tk = num(d.pv.Tk_Voc_Pct_Per_C), vmax = num(d.inv1.Max_DC_Input_Voltage_V);
            const perStr = panelsPerString(d.strings.maxPanelsPerString);
            if (!voc || !tk || !vmax || !perStr) return null;

            /* ระบบที่ใช้ Power Optimizer หรือ Micro-inverter คิดแบบนี้ไม่ได้
               แรงดันของสตริงถูกกำหนดโดยตัวออปติไมเซอร์ ไม่ใช่ผลรวมแรงดันของแผง
               ถ้าเอาสูตรบวก Voc มาใช้ จะได้ตัวเลขที่สูงเกินจริงมากและเตือนผิด
               ต้องไปดูตารางความยาวสตริงของผู้ผลิตออปติไมเซอร์แทน */
            const optQty = num(d.opt.qty, 0);
            if (optQty > 0) {
                const optV = num(d.opt.Max_Output_Voltage_V);
                return { level: 'info', title: 'ระบบใช้ Power Optimizer แรงดันสตริงไม่ได้มาจากผลรวม Voc ของแผง',
                    detail: 'ออปติไมเซอร์ควบคุมแรงดันขาออกของแต่ละจุด ความยาวสตริงจึงถูกจำกัดด้วยข้อกำหนดของผู้ผลิต ' +
                            'ไม่ใช่ด้วยการบวกแรงดันแผงตามอุณหภูมิ ระบบจึงข้ามการตรวจข้อนี้ให้ และต้องตรวจกับตารางของผู้ผลิตเอง',
                    evidence: 'ออปติไมเซอร์ ' + (d.opt.Model_Name || '-') +
                              ' จำนวน ' + fmt(optQty, 0) + ' ตัว · แผงต่อตัว ' + (d.opt.ratio || '-') +
                              (optV ? ' · แรงดันขาออกสูงสุด ' + fmt(optV, 0) + ' V' : ''),
                    fix: ['ตรวจความยาวสตริงกับตารางของผู้ผลิตออปติไมเซอร์',
                          'ตรวจว่าจำนวนออปติไมเซอร์ต่อสตริงอยู่ในช่วงต่ำสุดถึงสูงสุดที่กำหนด'],
                    kb: 'voc-cold' };
            }
            /* อุณหภูมิออกแบบ อ่านจาก asc-eit.js เพื่อให้ตรงกับหน้าออกแบบเสมอ
               เดิมตรึงไว้ 15 °C ขณะที่หน้าออกแบบใช้ 10 °C ตัวตรวจจึงหย่อนกว่าตัวสร้าง
               ซึ่งแปลว่าไม่มีวันจับอะไรได้ อันตรายกว่าไม่มีตัวตรวจเพราะทำให้วางใจผิด */
            const TMIN = (global.AscEIT && global.AscEIT.T_MIN_COLD) || 10;

            /* วสท. ข้อ 4.2 ให้ปรับแก้ได้สองวิธี คือสมการ (4.1) หรือตารางที่ 4.1
               ตารางเข้มกว่าสมการในช่วงอุณหภูมิของไทย จึงต้องคิดทั้งสองทางแล้วเลือกที่เข้มกว่า
               ไม่ใช่เลือกทางที่ให้ตัวเลขสวยกว่า */
            const vf = (global.AscEIT && global.AscEIT.vocFactor)
                     ? global.AscEIT.vocFactor(tk, TMIN)
                     : { k: 1 + (tk / 100) * (TMIN - 25), method: 'สมการ (4.1)' };
            const vocCold = voc * vf.k;
            const total = vocCold * perStr;

            /* เพดานมีสองตัว ไม่ใช่ตัวเดียว พิกัดอินเวอร์เตอร์ และพิกัดของตัวแผงเอง
               ตัวที่ต่ำกว่าคือตัวที่บังคับจริง ต้องบอกด้วยว่าตัวไหนเป็นตัวบังคับ */
            const pvMax = num(d.pv.Max_System_Voltage_V);
            const caps = [{ v: vmax, who: 'พิกัดขาเข้าอินเวอร์เตอร์' }];
            if (pvMax) caps.push({ v: pvMax, who: 'พิกัดของตัวแผง (Max_System_Voltage)' });
            caps.sort((a, b) => a.v - b.v);
            const cap = caps[0];
            const pct = total / cap.v * 100;

            const ev = 'Voc ' + fmt(voc) + ' V · Tk ' + fmt(tk) + ' %/°C · ที่ ' + TMIN + ' °C ปรับแก้ ×' +
                       fmt(vf.k, 4) + ' (' + vf.method + ') = ' + fmt(vocCold) +
                       ' V × ' + perStr + ' แผง = ' + fmt(total, 1) + ' V เทียบ' + cap.who + ' ' + fmt(cap.v, 0) + ' V';

            if (total > cap.v) return { level: 'error', title: 'แรงดันสตริงตอนอากาศเย็นเกิน' + cap.who,
                detail: 'คำนวณที่ ' + TMIN + ' °C ได้ ' + fmt(total, 1) + ' V ซึ่งเกิน ' + fmt(cap.v, 0) +
                        ' V เป็นเรื่องความปลอดภัย ไม่ใช่ประสิทธิภาพ',
                evidence: ev,
                fix: ['ลดจำนวนแผงต่อสตริงลงเหลือไม่เกิน ' + Math.floor(cap.v / vocCold) + ' แผง',
                      'ถ้าไซต์อยู่ภาคเหนือหรืออีสานบน ต้องตั้ง Tmin ให้ต่ำกว่า ' + TMIN + ' °C ซึ่งจะยิ่งเข้มกว่านี้'],
                kb: 'voc-cold', eit: (global.AscEIT && global.AscEIT.clause.vocCold) || '4.2 · ตารางที่ 4.1' };
            if (pct > 95) return { level: 'warn', title: 'แรงดันสตริงตอนอากาศเย็นใกล้ชนพิกัด',
                detail: 'ใช้ไปแล้ว ' + fmt(pct, 1) + ' % ของ' + cap.who + ' เหลือเผื่อน้อย',
                evidence: ev, fix: ['พิจารณาลดจำนวนแผงต่อสตริงลงหนึ่งแผ่นเพื่อความปลอดภัย'],
                kb: 'voc-cold', eit: (global.AscEIT && global.AscEIT.clause.vocCold) || '4.2 · ตารางที่ 4.1' };
            return { level: 'ok', title: 'แรงดันสตริงตอนอากาศเย็นอยู่ในพิกัด',
                detail: fmt(total, 1) + ' V คิดเป็น ' + fmt(pct, 1) + ' % ของ' + cap.who,
                evidence: ev, kb: 'voc-cold',
                eit: (global.AscEIT && global.AscEIT.clause.vocCold) || '4.2 · ตารางที่ 4.1' };
        }
    },

    {
        id: 'mppt-window',
        run(d) {
            const vmp = num(d.pv.Vmp_V), vmin = num(d.inv1.MPPT_Voltage_Min_V);
            const perStr = panelsPerString(d.strings.minPanelsPerString);
            if (!vmp || !vmin || !perStr) return null;
            if (num(d.opt.qty, 0) > 0) return null;   // ใช้ออปติไมเซอร์ แรงดันไม่ได้มาจากผลรวมของแผง
            /* เดิมใช้ตัวคูณ 0.85 ตายตัว ซึ่งหย่อนกว่าหน้าออกแบบที่คิดจาก Tk_Pmax จริง
               แผงที่ Tk_Pmax แรงกว่า -0.33 %/°C จะได้ตัวคูณต่ำกว่า 0.85
               ตัวตรวจแบบเดิมจึงปล่อยสตริงสั้นที่หน้าออกแบบไม่ยอมให้ผ่านไปได้ */
            const TMAX = (global.AscEIT && global.AscEIT.T_MAX_HOT) || 70;
            const TSTC = (global.AscEIT && global.AscEIT.T_STC)     || 25;
            const tkP  = num(d.pv.Tk_Pmax_Pct_Per_C);
            const hotFactor = tkP ? (1 + (tkP / 100) * (TMAX - TSTC)) : 0.85;
            const how = tkP
                ? 'ที่ ' + TMAX + ' °C ด้วย Tk_Pmax ' + fmt(tkP) + ' %/°C → ×' + fmt(hotFactor, 4)
                : 'ประมาณ ×0.85 เพราะดาต้าชีตไม่ระบุ Tk_Pmax';
            const vmpHot = vmp * hotFactor;
            const total = vmpHot * perStr;
            const ev = 'Vmp ' + fmt(vmp) + ' V · แผงร้อน ' + how + ' = ' + fmt(vmpHot) + ' V × ' + perStr +
                       ' แผง = ' + fmt(total, 1) + ' V เทียบ MPPT ขั้นต่ำ ' + fmt(vmin, 0) + ' V';
            if (total < vmin) return { level: 'error', title: 'แรงดันสตริงตอนแผงร้อนต่ำกว่าช่วง MPPT',
                detail: 'สตริงที่สั้นที่สุดให้ ' + fmt(total, 1) + ' V ซึ่งต่ำกว่า ' + fmt(vmin, 0) + ' V อินเวอร์เตอร์จะหลุดจากจุดกำลังสูงสุดในวันที่ร้อนจัด',
                evidence: ev, fix: ['เพิ่มจำนวนแผงต่อสตริงเป็นอย่างน้อย ' + Math.ceil(vmin / vmpHot) + ' แผง'],
                kb: 'mppt-window' };
            if (!tkP) return { level: 'warn', title: 'ตรวจช่วง MPPT ด้วยค่าประมาณ เพราะดาต้าชีตไม่มี Tk_Pmax',
                detail: 'ใช้ตัวคูณประมาณ 0.85 แทนการคิดจากสัมประสิทธิ์อุณหภูมิจริง ผลจึงเป็นการประมาณ ' +
                        'ถ้าแผงมี Tk_Pmax แรงกว่า -0.33 %/°C ค่าจริงจะต่ำกว่านี้',
                evidence: ev, fix: ['เปิดดาต้าชีตแผงแล้วกรอก Tk_Pmax_Pct_Per_C ให้ครบ แล้วประมวลผลใหม่'],
                kb: 'mppt-window' };
            return { level: 'ok', title: 'แรงดันสตริงอยู่ในช่วง MPPT',
                detail: fmt(total, 1) + ' V สูงกว่าขั้นต่ำ ' + fmt(vmin, 0) + ' V', evidence: ev, kb: 'mppt-window' };
        }
    },

    /* ---- ทิศทางและมุมเอียง ---- */
    {
        id: 'azimuth',
        run(d) {
            if (!d.polys.length) return null;
            const worst = d.polys.map(p => ({ id: p.id, off: offSouth(p.azimuth), tilt: num(p.slope, 0) }))
                                 .sort((x, y) => y.off - x.off)[0];
            const ev = d.polys.map(p => 'หลังคา ' + p.id + ' ทิศ ' + Math.round(((num(p.azimuth,0)%360)+360)%360) +
                                        '° เอียง ' + fmt(p.slope, 1) + '°').join(' · ');

            /* ทิศมีผลมากหรือน้อย ขึ้นกับมุมเอียงด้วย ไม่ได้ขึ้นกับทิศอย่างเดียว
               แผงที่วางเกือบราบ รับแสงจากทั่วท้องฟ้าใกล้เคียงกันทุกทิศ การหันผิดทิศ
               จึงแทบไม่เสียอะไร ถ้าเตือนโดยดูแต่ทิศ จะไปเตือนผิดกับหลังคาแบนที่ออกแบบ
               มาถูกต้องแล้ว ซึ่งทำให้ผู้ใช้เลิกเชื่อคำเตือนทั้งหมด */
            if (worst.tilt < 10) {
                return { level: 'ok', title: 'ทิศของหลังคาไม่ใช่ประเด็น เพราะแผงวางเกือบราบ',
                    detail: 'มุมเอียงเพียง ' + fmt(worst.tilt, 1) + '° แผงรับแสงใกล้เคียงกันทุกทิศ ถึงจะเบี่ยงจากทิศใต้ ' +
                            Math.round(worst.off) + '° ก็เสียพลังงานน้อยมาก',
                    evidence: ev, kb: 'azimuth-thailand' };
            }
            if (worst.off > 120) return { level: 'warn', title: 'มีหลังคาหันไปทางทิศเหนือ',
                detail: 'หลังคา ' + worst.id + ' เบี่ยงจากทิศใต้ ' + Math.round(worst.off) + '° ที่มุมเอียง ' +
                        fmt(worst.tilt, 1) + '° ซึ่งได้พลังงานน้อยกว่าหันทิศใต้อย่างมีนัยสำคัญ',
                evidence: ev,
                fix: ['ตรวจว่าทิศถูกต้องจริง โดยเปิดลูกศรทิศลาดในหน้าออกแบบเทียบกับภาพถ่ายดาวเทียม',
                      'ถ้าเป็นหลังคาจั่ว ให้ตรวจว่าไม่ได้กลายเป็นรางน้ำจากการสลับทิศผิดผืน'],
                kb: 'azimuth-thailand' };
            if (worst.off > 60) return { level: 'info', title: 'มีหลังคาหันออกจากทิศใต้พอสมควร',
                detail: 'หลังคา ' + worst.id + ' เบี่ยงจากทิศใต้ ' + Math.round(worst.off) + '° พบได้ปกติเมื่อยึดตามแนวอาคาร',
                evidence: ev, kb: 'azimuth-thailand' };
            return { level: 'ok', title: 'ทิศของหลังคาอยู่ในเกณฑ์ดี',
                detail: 'เบี่ยงจากทิศใต้มากที่สุด ' + Math.round(worst.off) + '°', evidence: ev, kb: 'azimuth-thailand' };
        }
    },

    {
        id: 'tilt',
        run(d) {
            if (!d.polys.length) return null;
            const tilts = d.polys.map(p => num(p.slope, 0));
            const lo = Math.min.apply(null, tilts), hi = Math.max.apply(null, tilts);
            const ev = d.polys.map(p => 'หลังคา ' + p.id + ' เอียง ' + fmt(p.slope, 1) + '°').join(' · ');
            if (lo < 5) return { level: 'warn', title: 'มุมเอียงต่ำมาก ฝุ่นจะสะสมเร็ว',
                detail: 'มุมต่ำสุด ' + fmt(lo, 1) + '° น้ำฝนไหลไม่แรงพอจะชะฝุ่นออก ค่าสูญเสียจากคราบสกปรกจะสูงกว่าปกติ',
                evidence: ev, fix: ['เพิ่มรอบการล้างแผง หรือพิจารณาระบบล้างอัตโนมัติ',
                                    'ตรวจว่าค่า Soiling Loss ที่กรอกไว้สอดคล้องกับมุมนี้'], kb: 'tilt-thailand' };
            if (hi > 25) return { level: 'warn', title: 'มุมเอียงชัน ต้องตรวจการยึดโครงสร้าง',
                detail: 'มุมสูงสุด ' + fmt(hi, 1) + '° เพิ่มแรงลมยกอย่างมีนัยสำคัญ',
                evidence: ev, fix: ['ตรวจการยึดโครงสร้างและจำนวนจุดยึดกับวิศวกรโครงสร้าง'], kb: 'tilt-thailand' };
            return { level: 'ok', title: 'มุมเอียงอยู่ในเกณฑ์',
                detail: 'ช่วง ' + fmt(lo, 1) + '° ถึง ' + fmt(hi, 1) + '°', evidence: ev, kb: 'tilt-thailand' };
        }
    },

    {
        id: 'ridge-eave',
        run(d) {
            if (!d.polys.length) return null;
            const bad = d.polys.filter(p => {
                const e = num(p.eaveHeight_m), r = num(p.ridgeHeight_m);
                return e !== null && r !== null && r < e - 0.005;
            });
            if (bad.length) return { level: 'warn', title: 'มีหลังคาที่สันต่ำกว่าชายคา',
                detail: 'พบ ' + bad.length + ' ผืน ซึ่งเป็นหลังคาลาดกลับด้าน ถ้าไม่ได้ตั้งใจทำปีกผีเสื้อ แปลว่ากรอกค่าสลับกัน',
                evidence: bad.map(p => 'หลังคา ' + p.id + ' ชายคา ' + fmt(p.eaveHeight_m) + ' ม. สัน ' + fmt(p.ridgeHeight_m) + ' ม.').join(' · '),
                fix: ['ตรวจว่ากรอกความสูงสลับช่องกันหรือไม่', 'ถ้าตั้งใจทำปีกผีเสื้อ ไม่ต้องแก้'], kb: 'per-roof-values' };
            return { level: 'ok', title: 'ความสูงสันและชายคาสมเหตุสมผลทุกผืน',
                detail: d.polys.length + ' ผืน', evidence: '', kb: 'per-roof-values' };
        }
    },

    {
        id: 'gable-valley',
        run(d) {
            if (d.polys.length < 2) return null;
            // ใช้ขอบเขตพิกัดจริงถ้ามี เพื่อรู้ว่าหลังคาผืนไหนอยู่ตรงไหนของไซต์
            const withWorld = d.polys.filter(p => (p.worldBoundary || []).length >= 3);
            if (withWorld.length < 2) return null;
            const cen = p => {
                const w = p.worldBoundary;
                return { x: w.reduce((s, q) => s + q.x, 0) / w.length, y: w.reduce((s, q) => s + q.y, 0) / w.length };
            };
            const valleys = [];
            for (let i = 0; i < withWorld.length; i++) {
                for (let j = i + 1; j < withWorld.length; j++) {
                    const A = withWorld[i], B = withWorld[j];
                    const ca = cen(A), cb = cen(B);
                    const dist = Math.hypot(ca.x - cb.x, ca.y - cb.y);
                    if (dist > 60) continue;              // ไกลเกินกว่าจะเป็นหลังคาที่ต่อกัน
                    const bAB = (Math.atan2(cb.x - ca.x, cb.y - ca.y) * 180 / Math.PI + 360) % 360;
                    const dev = (x, y) => { const t = Math.abs(((x - y + 540) % 360) - 180); return t; };
                    const aTo = dev(num(A.azimuth, 0), bAB) < 90;
                    const bTo = dev(num(B.azimuth, 0), (bAB + 180) % 360) < 90;
                    if (aTo && bTo) valleys.push({ a: A.id, b: B.id, aa: A.azimuth, ba: B.azimuth });
                }
            }
            if (valleys.length) return { level: 'warn', title: 'มีหลังคาที่ชายคาชนกัน (รางน้ำ) ไม่ใช่สันชนกัน',
                detail: 'หลังคาที่วางติดกันลาดเข้าหากัน ซึ่งเป็นรางน้ำหรือปีกผีเสื้อ ถ้าตั้งใจทำจั่วแปลว่าทิศของสองผืนสลับกันอยู่',
                evidence: valleys.map(v => 'หลังคา ' + v.a + ' (' + Math.round(v.aa) + '°) ↔ ' + v.b + ' (' + Math.round(v.ba) + '°)').join(' · '),
                fix: ['เปิดลูกศรทิศลาดในหน้าออกแบบเพื่อดูด้วยตา',
                      'ถ้าตั้งใจทำจั่ว กดปุ่มแก้ให้เป็นจั่ว ซึ่งสลับทิศทั้งสองผืนพร้อมกัน',
                      'สลับผืนเดียวจะได้เพิงแหงนต่อเนื่อง ไม่ใช่จั่ว'],
                kb: 'gable-vs-valley' };
            return { level: 'ok', title: 'ทิศของหลังคาที่ติดกันสอดคล้องกัน',
                detail: 'ตรวจ ' + withWorld.length + ' ผืน ไม่พบคู่ที่ชายคาชนกัน', evidence: '', kb: 'gable-vs-valley' };
        }
    },

    /* ---- เงาบัง ---- */
    {
        id: 'shading',
        run(d) {
            const ls = num(d.losses && d.losses.shading);
            const v = (ls !== null) ? ls : num(d.results && d.results.loss_Shading);
            if (v === null) return null;
            const ev = 'สูญเสียจากเงาบังทั้งปี ' + fmt(v, 2) + ' %';
            if (v >= 5) return { level: 'error', title: 'สูญเสียจากเงาบังสูงเกินเกณฑ์',
                detail: fmt(v, 2) + ' % ต่อปี ควรแก้ไข เพราะเงาที่บังแผงเพียงแผ่นเดียวทำให้ทั้งสตริงเสียกำลัง',
                evidence: ev,
                fix: ['จัดสตริงใหม่ ให้แผงที่โดนบังช่วงเวลาเดียวกันอยู่สตริงเดียวกัน',
                      'ย้ายหรือลดแผงในโซนที่โดนบังหนัก',
                      'ติด Power Optimizer เฉพาะสตริงที่มีปัญหา',
                      'ตัดแต่งกิ่งไม้ที่ควบคุมได้'],
                kb: 'shading-loss' };
            if (v >= 2) return { level: 'warn', title: 'สูญเสียจากเงาบังอยู่ในระดับที่ควรตรวจสอบ',
                detail: fmt(v, 2) + ' % ต่อปี ยอมรับได้ แต่ควรตรวจการจัดสตริง',
                evidence: ev, fix: ['ตรวจว่าแผงในโซนเงาไม่ได้พ่วงอยู่กับแผงที่ไม่ถูกบัง'], kb: 'shading-loss' };
            return { level: 'ok', title: 'สูญเสียจากเงาบังอยู่ในเกณฑ์ดี', detail: fmt(v, 2) + ' % ต่อปี', evidence: ev, kb: 'shading-loss' };
        }
    },

    {
        id: 'tree-growth',
        run(d) {
            const trees = d.mapFeatures.filter(f => f.properties && f.properties.drawMode === 'tree');
            if (!trees.length) return null;
            const noGrow = trees.filter(t => !num((t.properties.treeData || {}).growth_m, 0));
            if (noGrow.length) return { level: 'warn', title: 'มีต้นไม้ที่ยังไม่ได้เผื่อการเติบโต',
                detail: 'พบต้นไม้ ' + trees.length + ' ต้น โดย ' + noGrow.length + ' ต้นตั้งค่าเผื่อโตเป็นศูนย์ ระบบมีอายุใช้งาน 25 ปี ต้นไม้จะสูงขึ้นมากในช่วงเวลานั้น',
                evidence: trees.map((t, i) => 'ต้นที่ ' + (i + 1) + ' สูง ' + fmt((t.properties.treeData || {}).height_m, 1) +
                          ' ม. เผื่อโต ' + fmt((t.properties.treeData || {}).growth_m, 1) + ' ม.').join(' · '),
                fix: ['กรอกค่าเผื่อโตอย่างน้อยสำหรับ 10 ปี ไม้โตเร็ว 1–2 ม./ปี ไม้ทั่วไป 0.3–0.8 ม./ปี',
                      'ถ้าต้นไม้อยู่นอกเขตที่ควบคุมได้ ให้ระบุความเสี่ยงนี้ในเอกสารเสนอราคา'],
                kb: 'tree-growth' };
            return { level: 'ok', title: 'ต้นไม้ทุกต้นเผื่อการเติบโตไว้แล้ว', detail: trees.length + ' ต้น', evidence: '', kb: 'tree-growth' };
        }
    },

    /* ---- ค่าสูญเสียและสมรรถนะ ---- */
    {
        id: 'pr',
        run(d) {
            let pr = num(d.results && d.results.effPR);
            if (pr === null) return null;
            if (pr > 0 && pr <= 1.5) pr = pr * 100;        // บางที่เก็บเป็นสัดส่วน
            const ev = 'Performance Ratio ' + fmt(pr, 1) + ' %';
            if (pr < 70) return { level: 'error', title: 'Performance Ratio ต่ำกว่าเกณฑ์',
                detail: fmt(pr, 1) + ' % ระบบบนหลังคาที่ออกแบบดีควรได้ 75–82 % ต้องหาสาเหตุก่อนส่งรายงาน',
                evidence: ev,
                fix: ['ตรวจ DC/AC ว่าสูงเกินจนตัดยอดกำลังหรือไม่',
                      'ตรวจการสูญเสียจากเงาบัง',
                      'ตรวจว่าค่าสูญเสียที่กรอกไว้สูงผิดปกติหรือไม่',
                      'ถ้าเป็นผลจากการเลือกออกแบบโดยตั้งใจ ให้อธิบายไว้ในรายงาน'],
                kb: 'pr-benchmark' };
            if (pr < 75) return { level: 'warn', title: 'Performance Ratio ค่อนข้างต่ำ',
                detail: fmt(pr, 1) + ' % ต่ำกว่าช่วงที่ควรได้เล็กน้อย', evidence: ev,
                fix: ['ไล่ดูรายการสูญเสียในแผนภาพ Loss Diagram ว่าก้อนไหนใหญ่ผิดปกติ'], kb: 'pr-benchmark' };
            return { level: 'ok', title: 'Performance Ratio อยู่ในเกณฑ์', detail: fmt(pr, 1) + ' %', evidence: ev, kb: 'pr-benchmark' };
        }
    },

    {
        id: 'soiling',
        run(d) {
            const s = num(d.simParams.soilingLoss);
            if (s === null) return null;
            const tilts = d.polys.map(p => num(p.slope, 0));
            const lo = tilts.length ? Math.min.apply(null, tilts) : null;
            const ev = 'Soiling Loss ที่กรอก ' + fmt(s, 1) + ' %' + (lo !== null ? ' · มุมเอียงต่ำสุด ' + fmt(lo, 1) + '°' : '');
            if (s < 2) return { level: 'warn', title: 'ค่าสูญเสียจากคราบสกปรกต่ำผิดปกติ',
                detail: 'กรอกไว้ ' + fmt(s, 1) + ' % ซึ่งต่ำกว่าที่พบจริงในไทย ตัวเลขผลตอบแทนในรายงานจะสูงเกินจริง',
                evidence: ev, fix: ['พื้นที่ทั่วไปใช้ 2–3 % เขตอุตสาหกรรมใช้ 4–6 %'], kb: 'soiling-thailand' };
            if (lo !== null && lo < 10 && s < 4) return { level: 'warn', title: 'มุมเอียงต่ำแต่ตั้งค่าฝุ่นไว้น้อย',
                detail: 'มุม ' + fmt(lo, 1) + '° น้ำฝนชะฝุ่นได้ไม่ดี แต่ตั้ง Soiling ไว้เพียง ' + fmt(s, 1) + ' %',
                evidence: ev, fix: ['เพิ่มค่าเป็น 4–6 % หรือวางแผนล้างแผงถี่ขึ้น'], kb: 'soiling-thailand' };
            return { level: 'ok', title: 'ค่าสูญเสียจากคราบสกปรกสมเหตุสมผล', detail: fmt(s, 1) + ' %', evidence: ev, kb: 'soiling-thailand' };
        }
    },

    {
        id: 'bifacial',
        run(d) {
            const isBi = String(d.pv.Is_Bifacial || '').toLowerCase() === 'true';
            if (!isBi) return null;
            const gc = num(d.simParams.groundClearance_m);
            const ev = 'แผงสองหน้า Bifaciality ' + fmt(d.pv.Bifaciality_Factor, 2) +
                       (gc !== null ? ' · ระยะยกแผง ' + fmt(gc, 2) + ' ม.' : '');
            return { level: 'info', title: 'ใช้แผงสองหน้า ต้องตรวจค่า Albedo และระยะยกแผง',
                detail: 'ผลที่ได้จากด้านหลังขึ้นกับสีของผิวหลังคาและระยะยกแผง ถ้ายกต่ำกว่า 20 ซม. แทบไม่ได้ประโยชน์',
                evidence: ev,
                fix: ['หลังคาเมทัลชีทสีอ่อนใช้ Albedo 0.5–0.7 สีเข้มใช้ 0.1–0.2',
                      'ถ้ายกแผงต่ำ ให้ทบทวนว่าคุ้มกับส่วนต่างราคาแผงสองหน้าหรือไม่'],
                kb: 'bifacial' };
        }
    },

    /* ---- ผังและพื้นที่ ---- */
    {
        id: 'edge-setback',
        run(d) {
            const cm = num(d.simParams.innerEdgeGapCm);
            let v = cm;
            if (v === null && d.polys.length) {
                const pc = d.polys[0].panelConfig || {};
                if (num(pc.innerEdgeGapM) !== null) v = num(pc.innerEdgeGapM) * 100;
            }
            if (v === null) return null;
            const ev = 'ระยะเว้นขอบด้านใน ' + fmt(v, 0) + ' ซม.';
            if (v < 60) return { level: 'warn', title: 'ระยะเว้นขอบหลังคาน้อยกว่าแนวปฏิบัติทั่วไป',
                detail: 'ตั้งไว้ ' + fmt(v, 0) + ' ซม. แนวปฏิบัติทั่วไปคืออย่างน้อย 60–100 ซม. เพื่อการตรวจสอบ การดับเพลิง และลดแรงลมยกที่ขอบ',
                evidence: ev, fix: ['เพิ่มระยะเว้นขอบ หรือยืนยันกับเจ้าของอาคารและผู้รับประกันภัยว่ายอมรับได้'],
                kb: 'edge-setback' };
            return { level: 'ok', title: 'ระยะเว้นขอบหลังคาอยู่ในแนวปฏิบัติ', detail: fmt(v, 0) + ' ซม.', evidence: ev, kb: 'edge-setback' };
        }
    },

    {
        id: 'panel-count-match',
        run(d) {
            const fromLayout = d.polys.reduce((s, p) => s + ((p.customLayout || []).length), 0);
            const declared = num(d.counts.totalPanels);
            if (!fromLayout || declared === null) return null;
            const ev = 'ผังมี ' + fromLayout + ' แผง · ระบุไว้ ' + declared + ' แผง';
            if (fromLayout !== declared) return { level: 'warn', title: 'จำนวนแผงในผังไม่ตรงกับที่ระบุไว้',
                detail: 'ต่างกัน ' + Math.abs(fromLayout - declared) + ' แผง อาจเกิดจากปรับผังแล้วยังไม่ได้กดคำนวณใหม่',
                evidence: ev, fix: ['กลับไปที่หน้าออกแบบ กดประมวลผลใหม่ แล้วส่งออก DB2 อีกครั้ง'], kb: 'file-flow' };
            return { level: 'ok', title: 'จำนวนแผงในผังตรงกับที่ระบุ', detail: declared + ' แผง', evidence: ev, kb: 'file-flow' };
        }
    },

    {
        id: 'optimizer-count',
        run(d) {
            const q = num(d.opt.qty, 0);
            if (!q) return null;
            const ratio = num(d.opt.ratio, 1) || 1;
            const panels = num(d.counts.totalPanels);
            if (panels === null) return null;
            const need = Math.ceil(panels / ratio);
            const ev = 'แผง ' + panels + ' แผ่น ÷ ' + ratio + ' แผงต่อตัว = ต้องใช้ ' + need + ' ตัว · ระบุไว้ ' + q + ' ตัว';
            if (q < need) return { level: 'error', title: 'จำนวน Power Optimizer ไม่พอกับจำนวนแผง',
                detail: 'ขาดไป ' + (need - q) + ' ตัว แผงส่วนที่ไม่มีออปติไมเซอร์จะต่อเข้าระบบไม่ได้',
                evidence: ev, fix: ['เพิ่มจำนวนออปติไมเซอร์เป็น ' + need + ' ตัว'], kb: 'shading-loss' };
            if (q > need) return { level: 'warn', title: 'จำนวน Power Optimizer เกินความจำเป็น',
                detail: 'เกินมา ' + (q - need) + ' ตัว เป็นต้นทุนที่ไม่ได้ใช้',
                evidence: ev, fix: ['ปรับจำนวนลงเหลือ ' + need + ' ตัว'], kb: 'shading-loss' };
            return { level: 'ok', title: 'จำนวน Power Optimizer สอดคล้องกับจำนวนแผง',
                detail: q + ' ตัว สำหรับ ' + panels + ' แผง', evidence: ev, kb: 'shading-loss' };
        }
    },

    {
        id: 'mppt-current',
        run(d) {
            if (num(d.opt.qty, 0) > 0) return null;      // ออปติไมเซอร์ควบคุมกระแสเอง
            const isc = num(d.pv.Isc_A), imax = num(d.inv1.Max_Input_Current_MPPT_A);
            const mppts = num(d.inv1.Number_of_MPPTs) * Math.max(num(d.inv1.qty, 1), 1);
            const nStr = parseInt(String(d.strings.totalStringsUsed || '').replace(/[^\d]/g, ''), 10);
            if (!isc || !imax || !mppts || !nStr) return null;
            const perM = nStr / mppts;
            const cur = Math.ceil(perM) * isc;
            const ev = nStr + ' สตริง ÷ ' + mppts + ' ช่อง MPPT = ' + fmt(perM, 1) +
                       ' สตริงต่อช่อง × Isc ' + fmt(isc) + ' A = ' + fmt(cur, 1) + ' A เทียบพิกัด ' + fmt(imax, 1) + ' A';
            if (cur > imax) return { level: 'error', title: 'กระแสขาเข้าต่อช่อง MPPT เกินพิกัดอินเวอร์เตอร์',
                detail: 'ต่อสตริงขนานเข้าช่องเดียวกันมากเกินไป กระแสรวม ' + fmt(cur, 1) + ' A เกิน ' + fmt(imax, 1) + ' A',
                evidence: ev,
                fix: ['ลดจำนวนสตริงต่อช่องเหลือไม่เกิน ' + Math.floor(imax / isc) + ' สตริง',
                      'หรือเพิ่มจำนวนอินเวอร์เตอร์เพื่อให้มีช่อง MPPT มากขึ้น'], kb: 'mppt-current' };
            if (Math.abs(perM - Math.round(perM)) > 0.01) return { level: 'info', title: 'จำนวนสตริงกระจายลงช่อง MPPT ไม่เท่ากัน',
                detail: 'ช่องที่รับสตริงมากกว่าจะร้อนกว่าและเป็นตัวจำกัดสมรรถนะของทั้งเครื่อง',
                evidence: ev, fix: ['ปรับจำนวนสตริงให้หารลงตัวกับจำนวนช่อง MPPT ถ้าทำได้'], kb: 'mppt-current' };
            return { level: 'ok', title: 'กระแสขาเข้าต่อช่อง MPPT อยู่ในพิกัด',
                detail: fmt(cur, 1) + ' A จากพิกัด ' + fmt(imax, 1) + ' A', evidence: ev, kb: 'mppt-current' };
        }
    },

    {
        id: 'ac-breaker',
        run(d) {
            const iac = num(d.inv1.Max_AC_Output_Current_A) * Math.max(num(d.inv1.qty, 1), 1);
            const brk = num(d.bom.protection && d.bom.protection.ac_breaker_amp);
            if (!iac || !brk) return null;
            const need = iac * 1.25;
            const ev = 'กระแสขาออกอินเวอร์เตอร์ ' + fmt(iac, 0) + ' A × 1.25 = ต้องใช้อย่างน้อย ' +
                       fmt(need, 0) + ' A · เลือกไว้ ' + fmt(brk, 0) + ' A';
            /* ตัวคูณ 1.25 มาจากข้อกำหนดโหลดต่อเนื่องในมาตรฐานการติดตั้งทางไฟฟ้าเล่มหลัก
               ไม่ได้มาจาก 022013-25 จึงต้องระบุเล่มให้ตรง ไม่งั้นจะกลายเป็นอ้างผิดเล่ม
               ในเอกสารที่มีผลผูกพันกับลูกค้า */
            const STD_MAIN = 'วสท. 022001-22 มาตรฐานการติดตั้งทางไฟฟ้าสำหรับประเทศไทย';
            if (brk < need) return { level: 'error', title: 'เบรกเกอร์ฝั่งไฟสลับเล็กกว่าที่มาตรฐานกำหนด',
                detail: 'ระบบโซลาร์จัดเป็นโหลดต่อเนื่อง ต้องใช้ตัวคูณ 1.25 เบรกเกอร์จะตัดขณะใช้งานปกติ',
                evidence: ev, fix: ['เปลี่ยนเป็นเบรกเกอร์ขนาดอย่างน้อย ' + fmt(Math.ceil(need / 5) * 5, 0) + ' A'],
                kb: 'breaker-sizing', eitStd: STD_MAIN };
            if (brk > need * 1.6) return { level: 'warn', title: 'เบรกเกอร์ฝั่งไฟสลับใหญ่เกินไป',
                detail: 'เบรกเกอร์ที่ใหญ่เกินจะไม่ตัดวงจรก่อนที่สายจะร้อนเกินพิกัด ต้องตรวจว่าสายรับกระแสได้ถึงพิกัดเบรกเกอร์',
                evidence: ev, fix: ['ตรวจความสามารถนำกระแสของสายเทียบกับพิกัดเบรกเกอร์ ตารางที่ 5-20'],
                kb: 'breaker-sizing', eitStd: STD_MAIN };
            return { level: 'ok', title: 'ขนาดเบรกเกอร์ฝั่งไฟสลับเหมาะสม',
                detail: fmt(brk, 0) + ' A จากที่ต้องการอย่างน้อย ' + fmt(need, 0) + ' A', evidence: ev,
                kb: 'breaker-sizing', eitStd: STD_MAIN };
        }
    },

    {
        /* วสท. ข้อ 3.4.3.1 (1) หน้า 25-26 · การป้องกันกระแสเกินใน PV string

           กฎเดิมชื่อ dc-breaker ตรวจแค่ครึ่งซ้ายของอสมการ คือฟิวส์ต้องไม่เล็กเกินไป
           แต่มาตรฐานกำหนดขอบเขตไว้ทั้งสองด้าน

               สมการ (3.2)  I_STRING_MAX = 1.25 × I_SC_MOD
               สมการ (3.1)  I_STRING_MAX < I_n ≤ I_MOD_MAX_OCPR

           ขอบบนคือเรื่องความปลอดภัย ฟิวส์ที่ใหญ่เกินพิกัดของแผงจะไม่ตัดทันเวลา
           สายภายในแผงอาจไหม้ก่อน ค่านี้มีอยู่ในดาต้าชีตทุกไฟล์ชื่อ Max_Series_Fuse_Rating_A
           กฎเดิมจึงเคยประทับตราว่า "เหมาะสม" ให้ฟิวส์ที่ใหญ่เกินพิกัดแผงได้

           อีกเรื่องที่มาตรฐานกำหนดคือ ไม่ใช่ทุกระบบต้องมีฟิวส์สตริง
               ต้องมีก็ต่อเมื่อ  I_F_STRING + I_BFtotal > I_MOD_MAX_OCPR
               โดย I_F_STRING = (N_S − 1) × I_STRING_MAX
           ระบบที่ขนานกันน้อยสตริงจึงไม่ต้องมี การใส่มาก็ไม่ผิด แต่เป็นต้นทุนที่ไม่บังคับ */
        id: 'string-ocpr',
        run(d) {
            const isc  = num(d.pv.Isc_A);
            if (!isc) return null;

            const brk  = num(d.bom.protection && d.bom.protection.dc_breaker_amp);
            const ocpr = num(d.pv.Max_Series_Fuse_Rating_A);
            const nS   = num(d.strings.totalStringsUsed);   // มาจาก innerText จึงเป็นสตริง ต้องแปลงก่อน
            const K    = (global.AscEIT && global.AscEIT.STRING_MAX_FACTOR) || 1.25;
            const CL   = eitClause('stringFuse') || '3.4.3.1';

            const iStrMax = K * isc;                                    // สมการ (3.2)
            const iFStr   = (nS && nS > 1) ? (nS - 1) * iStrMax : null; // I_F_STRING
            const required = (ocpr && iFStr !== null) ? (iFStr > ocpr) : null;

            /* ข้อความบอกว่าตามมาตรฐานแล้วต้องมีฟิวส์หรือไม่ ใช้ต่อท้ายทุกกรณี */
            const need = (required === null)
                ? 'ตัดสินไม่ได้ว่าจำเป็นต้องมีฟิวส์หรือไม่ เพราะขาดจำนวนสตริงหรือพิกัดฟิวส์สูงสุดของแผง'
                : required
                    ? 'ระบบนี้ต้องมีฟิวส์สตริงตามมาตรฐาน เพราะ I_F_STRING ' + fmt(iFStr, 1) +
                      ' A เกินพิกัดฟิวส์สูงสุดของแผง ' + fmt(ocpr, 0) + ' A'
                    : 'ระบบนี้ไม่จำเป็นต้องมีฟิวส์สตริงตามมาตรฐาน เพราะ I_F_STRING ' + fmt(iFStr, 1) +
                      ' A ไม่เกินพิกัดฟิวส์สูงสุดของแผง ' + fmt(ocpr, 0) + ' A';

            const ev = 'Isc ' + fmt(isc) + ' A × ' + K + ' = I_STRING_MAX ' + fmt(iStrMax, 1) + ' A' +
                       (ocpr ? ' · พิกัดฟิวส์สูงสุดของแผง ' + fmt(ocpr, 0) + ' A' : ' · แผงไม่ระบุพิกัดฟิวส์สูงสุด') +
                       (nS ? ' · ' + fmt(nS, 0) + ' สตริงขนาน I_F_STRING ' + (iFStr === null ? '—' : fmt(iFStr, 1) + ' A') : '') +
                       (brk ? ' · BOM เลือกไว้ ' + fmt(brk, 0) + ' A' : ' · BOM ไม่มีฟิวส์สตริง');

            /* ── ไม่มีฟิวส์ใน BOM ──────────────────────────────────────── */
            if (!brk) {
                if (required === true) return { level: 'error', title: 'ขาดฟิวส์สตริงที่มาตรฐานบังคับ',
                    detail: need + ' แต่รายการวัสดุไม่มีอุปกรณ์ป้องกันฝั่งไฟตรง',
                    evidence: ev, fix: ['เพิ่มฟิวส์สตริงพิกัดระหว่าง ' + fmt(iStrMax, 1) + ' A ถึง ' + fmt(ocpr, 0) + ' A'],
                    kb: 'eit-string-ocpr', eit: CL };
                if (required === false) return { level: 'ok', title: 'ไม่ต้องมีฟิวส์สตริง และรายการวัสดุก็ไม่มี',
                    detail: need, evidence: ev, kb: 'eit-string-ocpr', eit: CL };
                return null;                       // ข้อมูลไม่พอ ต้องเงียบตามกติกาของไฟล์นี้
            }

            /* ── ขอบล่าง · ฟิวส์เล็กเกินไป จะตัดขณะใช้งานปกติ ──────────── */
            if (brk <= iStrMax) return { level: 'error', title: 'ฟิวส์สตริงเล็กกว่าที่มาตรฐานกำหนด',
                detail: 'มาตรฐานกำหนด I_STRING_MAX < I_n ฟิวส์ที่ไม่เกิน ' + fmt(iStrMax, 1) +
                        ' A จะตัดวงจรขณะใช้งานปกติ · ' + need,
                evidence: ev,
                fix: ['เปลี่ยนเป็นพิกัดมากกว่า ' + fmt(iStrMax, 1) + ' A' +
                      (ocpr ? ' แต่ไม่เกิน ' + fmt(ocpr, 0) + ' A' : '')],
                kb: 'eit-string-ocpr', eit: CL };

            /* ── ไม่มีพิกัดฟิวส์สูงสุดของแผง ตรวจขอบบนไม่ได้ ────────────
               กรณีนี้ห้ามเงียบ เพราะ "ไม่รู้" ในเรื่องนี้แปลว่าอันตราย */
            if (!ocpr) return { level: 'warn', title: 'ตรวจขอบบนของฟิวส์สตริงไม่ได้ ดาต้าชีตแผงไม่ระบุพิกัดฟิวส์สูงสุด',
                detail: 'ผ่านขอบล่างแล้ว แต่มาตรฐานกำหนดขอบบนไว้ด้วยว่า I_n ≤ I_MOD_MAX_OCPR ' +
                        'ฟิวส์ที่ใหญ่เกินพิกัดแผงจะไม่ตัดทันเวลา สายภายในแผงอาจไหม้ก่อน',
                evidence: ev,
                fix: ['เปิดดาต้าชีตแผงหาค่า Maximum Series Fuse Rating แล้วกรอกลงฟิลด์ Max_Series_Fuse_Rating_A',
                      'เทียบด้วยมือว่าฟิวส์ ' + fmt(brk, 0) + ' A ไม่เกินค่านั้น'],
                kb: 'eit-string-ocpr', eit: CL };

            /* ── ขอบบน · ฟิวส์ใหญ่เกินพิกัดของแผง ───────────────────────── */
            if (brk > ocpr) return { level: 'error', title: 'ฟิวส์สตริงใหญ่เกินพิกัดที่แผงทนได้',
                detail: 'มาตรฐานกำหนด I_n ≤ I_MOD_MAX_OCPR แต่เลือกไว้ ' + fmt(brk, 0) +
                        ' A ซึ่งเกิน ' + fmt(ocpr, 0) + ' A ของแผง ฟิวส์จะไม่ตัดทันเวลา ' +
                        'สายภายในแผงอาจไหม้ก่อน · ' + need,
                evidence: ev,
                fix: ['เปลี่ยนเป็นพิกัดไม่เกิน ' + fmt(ocpr, 0) + ' A',
                      'สูตรที่หน้าออกแบบใช้ปัดขึ้นทีละ 5 A จากกระแสทำงาน จึงข้ามพิกัดแผงได้ ต้องเลือกด้วยมือในกรณีนี้'],
                kb: 'eit-string-ocpr', eit: CL };

            /* ── ใช้พิกัดของแผงเต็มพอดี ยังผ่านมาตรฐาน แต่ไม่เหลือเผื่อ ── */
            if (brk === ocpr) return { level: 'info', title: 'ฟิวส์สตริงใช้พิกัดของแผงเต็มพอดี ไม่เหลือเผื่อ',
                detail: 'พิกัด ' + fmt(brk, 0) + ' A เท่ากับพิกัดสูงสุดที่แผงทนได้พอดี ซึ่งมาตรฐานยอมรับ ' +
                        'เพราะเขียนไว้ว่า I_n ≤ I_MOD_MAX_OCPR แต่ถ้าเปลี่ยนรุ่นแผงเป็นรุ่นที่พิกัดต่ำกว่านี้ ' +
                        'จะกลายเป็นเกินทันที · ' + need,
                evidence: ev, fix: ['ถ้ามีพิกัดรองที่ต่ำกว่าและยังเกิน ' + fmt(iStrMax, 1) + ' A ควรเลือกตัวนั้นแทน'],
                kb: 'eit-string-ocpr', eit: CL };

            /* ── ผ่านทั้งสองขอบ แต่ตามมาตรฐานแล้วไม่จำเป็นต้องมี ────────── */
            if (required === false) return { level: 'info', title: 'ขนาดฟิวส์สตริงถูกต้อง แต่มาตรฐานไม่ได้บังคับให้มี',
                detail: need + ' ฟิวส์ที่ใส่มาจึงเป็นการเผื่อไว้ ไม่ผิดมาตรฐาน แต่เป็นต้นทุนที่เพิ่มโดยไม่บังคับ',
                evidence: ev,
                fix: ['ถ้าต้องการลดต้นทุน ตัดฟิวส์สตริงออกได้ตามมาตรฐาน แต่ยังต้องมีสวิตช์ตัดตอนฝั่งไฟตรง',
                      'ถ้าจะเก็บไว้ ให้ระบุในเอกสารว่าเป็นการเผื่อโดยตั้งใจ'],
                kb: 'eit-string-ocpr', eit: CL };

            return { level: 'ok', title: 'ขนาดฟิวส์สตริงอยู่ในเกณฑ์ทั้งขอบล่างและขอบบน',
                detail: fmt(iStrMax, 1) + ' A < ' + fmt(brk, 0) + ' A ≤ ' + fmt(ocpr, 0) + ' A · ' + need,
                evidence: ev, kb: 'eit-string-ocpr', eit: CL };
        }
    },


    {
        /* วสท. ข้อ 3.1 หน้า 23 · เพดานแรงดันของระบบตามประเภทอาคาร
               (1) ไม่เกิน 1,000 V สำหรับอาคารที่พักอาศัย
               (2) ไม่เกิน 1,500 V สำหรับอาคารอื่น solar farm และ solar floating

           DB2 ยังไม่มีฟิลด์ประเภทอาคาร รอบนี้จึงตัดสินได้เต็มปากเฉพาะเพดาน 1,500 V
           ส่วนช่วง 1,000-1,500 V ต้องให้ผู้ออกแบบยืนยันประเภทอาคารเอง
           วิธีนี้ไม่ต้องแก้โครงสร้าง DB2 และไม่เดาแทนผู้ใช้ */
        id: 'sys-voltage',
        run(d) {
            const voc = num(d.pv.Voc_V), tk = num(d.pv.Tk_Voc_Pct_Per_C);
            const perStr = panelsPerString(d.strings.maxPanelsPerString);
            if (!voc || !tk || !perStr) return null;
            if (num(d.opt.qty, 0) > 0) return null;   // ออปติไมเซอร์คุมแรงดันเอง คิดแบบนี้ไม่ได้

            const E = global.AscEIT;
            const TMIN = (E && E.T_MIN_COLD) || 10;
            const vf = (E && E.vocFactor) ? E.vocFactor(tk, TMIN)
                                          : { k: 1 + (tk / 100) * (TMIN - 25), method: 'สมการ (4.1)' };
            const total = voc * vf.k * perStr;
            const RES = (E && E.SYS_V_RESIDENTIAL) || 1000;
            const OTH = (E && E.SYS_V_OTHER)       || 1500;
            const CL  = eitClause('sysVolt') || '3.1';
            const ev = 'แรงดันสตริงที่ ' + TMIN + ' °C = ' + fmt(total, 1) + ' V (' + perStr +
                       ' แผง × ' + fmt(voc * vf.k) + ' V) · เพดานที่พักอาศัย ' + RES +
                       ' V · เพดานอาคารอื่น ' + OTH + ' V';

            if (total > OTH) return { level: 'error', title: 'แรงดันระบบเกินเพดานสูงสุดที่มาตรฐานอนุญาต',
                detail: 'มาตรฐานกำหนดเพดานไว้ที่ ' + OTH + ' V สำหรับอาคารทุกประเภท ' +
                        'ค่าที่ออกแบบไว้ ' + fmt(total, 1) + ' V จึงเกินไม่ว่าอาคารจะเป็นประเภทใด',
                evidence: ev,
                fix: ['ลดจำนวนแผงต่อสตริงลงเหลือไม่เกิน ' + Math.floor(OTH / (voc * vf.k)) + ' แผง'],
                kb: 'voc-cold', eit: CL };

            if (total > RES) return { level: 'warn', title: 'แรงดันระบบเกิน ' + RES + ' V ใช้กับอาคารที่พักอาศัยไม่ได้',
                detail: 'มาตรฐานจำกัดอาคารที่พักอาศัยไว้ที่ ' + RES + ' V ส่วนอาคารอื่น solar farm ' +
                        'และ solar floating ใช้ได้ถึง ' + OTH + ' V ต้องยืนยันประเภทอาคารก่อนสั่งอุปกรณ์',
                evidence: ev,
                fix: ['ถ้าเป็นบ้านหรืออาคารที่พักอาศัย ลดจำนวนแผงต่อสตริงลงเหลือไม่เกิน ' +
                      Math.floor(RES / (voc * vf.k)) + ' แผง',
                      'ถ้าเป็นโรงงาน อาคารพาณิชย์ หรือ solar farm ให้ระบุประเภทอาคารไว้ในเอกสารประกอบการยื่น'],
                kb: 'voc-cold', eit: CL };

            return { level: 'ok', title: 'แรงดันระบบอยู่ในเพดานของอาคารทุกประเภท',
                detail: fmt(total, 1) + ' V ไม่เกิน ' + RES + ' V จึงใช้ได้ทั้งที่พักอาศัยและอาคารอื่น',
                evidence: ev, kb: 'voc-cold', eit: CL };
        }
    },

    {
        /* วสท. ข้อ 3.6.2 (3) และตารางที่ 3.2 หน้า 32-33 · อุปกรณ์ป้องกันไฟกระชาก

           เดิมกฎนี้ตอบได้แค่ "ต้องยืนยัน class เอง" เพราะโปรแกรมไม่รู้เรื่องระบบล่อฟ้าของอาคาร
           ตอนนี้หน้าออกแบบถามแล้วสองข้อ (มีล่อฟ้าไหม / รักษาระยะแยก S ได้ไหม)
           จึงตัดสินจากตารางที่ 3.2 ได้จริง

           ที่ยังไม่เปลี่ยนคือหลักการ ข้อมูลไม่พอต้องเตือน ไม่ใช่เดาเป็น class II
           เพราะ class II ผิดในสองในสามเคสของตาราง */
        id: 'spd',
        run(d) {
            const p = d.bom.protection;
            if (!p) return null;
            const CL = eitClause('spd') || '3.6.2 · ตารางที่ 3.2';
            const isNew = (p.dc_spd_class !== undefined) || (p.ac_spd_class !== undefined) ||
                          (p.signage_sets !== undefined);

            /* ไฟล์ DB2 ที่สร้างก่อนมีฟิลด์นี้ ต้องไม่กลายเป็น error จากการขาดฟิลด์ */
            if (!isNew) return { level: 'warn', title: 'ไฟล์นี้ยังไม่มีข้อมูลชนิด SPD จึงตรวจให้ไม่ได้',
                detail: 'ไฟล์ถูกสร้างก่อนที่ระบบจะบันทึกชนิด SPD ลง DB2 มาตรฐานบังคับให้มี SPD ' +
                        'ทั้งฝั่งไฟตรงและฝั่งไฟสลับ ต้องตรวจจากรายการวัสดุด้วยตาแทน',
                evidence: 'ไม่พบฟิลด์ dc_spd_class และ ac_spd_class ใน engineering_and_bom.protection',
                fix: ['เปิดโครงการในหน้าออกแบบแล้วกด Generate BOM ใหม่ ข้อมูลจะครบและตรวจได้อัตโนมัติ'],
                kb: 'eit-spd', eit: CL };

            const miss = [];
            if (!p.dc_spd_class) miss.push('ฝั่งไฟตรง');
            if (!p.ac_spd_class) miss.push('ฝั่งไฟสลับ');
            const ev = 'SPD ฝั่งไฟตรง ' + (p.dc_spd_class ? 'class ' + p.dc_spd_class : 'ไม่มี') +
                       ' · ฝั่งไฟสลับ ' + (p.ac_spd_class ? 'class ' + p.ac_spd_class : 'ไม่มี') +
                       (d.inv1.DC_SPD_Type ? ' · อินเวอร์เตอร์ระบุ DC ' + d.inv1.DC_SPD_Type : '');

            /* ก่อนอื่นดูว่า LPS info ระบุแล้วหรือยัง — ถ้ายังไม่ระบุ นี่ไม่ใช่ error แต่เป็น warn
               (SPD ถูก addRow ลง BOM แล้วโดยระบุ "ต้องระบุชนิด" หมายเหตุไว้)
               ก่อนหน้านี้จะขึ้น error "ขาด SPD" ก่อน ทั้งที่ผู้ใช้แค่ยังไม่กรอก LPS */
            const want = (global.AscEIT && global.AscEIT.spdClassFor) ? global.AscEIT.spdClassFor(d.lps) : null;
            if (miss.length && !want) return { level: 'warn',
                title: 'ยังตัดสินชนิด SPD ไม่ได้ เพราะยังไม่ได้ระบุระบบป้องกันฟ้าผ่าของอาคาร',
                detail: 'ตาราง 3.2 ให้ class ของ SPD ตามระบบป้องกันฟ้าผ่า SPD ในรายการวัสดุถูกใส่แล้ว ' +
                        'แต่ยังไม่ระบุชนิด (Type I / Type II) กรุณากรอก LPS เพื่อให้ระบบเลือกให้อัตโนมัติ',
                evidence: ev,
                fix: ['ไปที่ขั้นที่ 1 (Design) กรอกช่อง "ระบบป้องกันฟ้าผ่าของอาคาร" ให้ครบ',
                      'แล้วกด Generate BOM ใหม่ — ระบบจะเลือกชนิด SPD ให้เอง'],
                kb: 'eit-lps', eit: CL };

            if (miss.length) return { level: 'error', title: 'ขาดอุปกรณ์ป้องกันไฟกระชาก ' + miss.join(' และ '),
                detail: 'มาตรฐานบังคับให้มี SPD ทั้งสองฝั่ง การขาดฝั่งใดฝั่งหนึ่งทำให้อุปกรณ์ปลายทาง ' +
                        'เสียหายได้จากฟ้าผ่าเหนี่ยวนำ ซึ่งเกิดบ่อยในไทย',
                evidence: ev, fix: ['เพิ่ม SPD ' + miss.join(' และ ') + ' ลงในรายการวัสดุ'],
                kb: 'eit-spd', eit: CL };

            /* มี SPD ครบแต่ยังไม่ระบุระบบล่อฟ้า = ตัดสิน class ไม่ได้ ต้องเตือน (4.13.3 · เดิมหลุดไปอ่าน want.dc ของ null แล้วพัง) */
            if (!want) return { level: 'warn', title: 'ยังตัดสินชนิด SPD ไม่ได้ เพราะไม่รู้ระบบป้องกันฟ้าผ่าของอาคาร',
                detail: 'ตารางที่ 3.2 ให้ชนิดของ SPD ตามระบบป้องกันฟ้าผ่าของอาคาร ' +
                        'ถ้าอาคารมีระบบป้องกันฟ้าผ่าภายนอกและรักษาระยะแยก S ไว้ไม่ได้ ต้องใช้ class I ทั้งสองฝั่ง ' +
                        'ซึ่งเป็นคนละของกับ class II ทั้งราคาและพิกัด การเดาเป็น class II จึงผิดในสองในสามเคสของตาราง',
                evidence: ev,
                fix: ['ไปที่ขั้นที่ 1 กรอกช่อง "ระบบป้องกันฟ้าผ่าของอาคาร" ให้ครบ แล้วกด Generate BOM ใหม่',
                      'ถ้ายังไม่รู้ ต้องไปดูหน้างานหรือถามเจ้าของอาคารก่อนสั่งของ'],
                kb: 'eit-lps', eit: CL };

            /* ถึงตรงนี้แปลว่ามีของครบทั้งสองฝั่ง และรู้ class ที่ตารางกำหนดแล้ว */

            const wrong = [];
            if (String(p.dc_spd_class) !== want.dc) wrong.push('ฝั่งไฟตรงควรเป็น class ' + want.dc);
            if (String(p.ac_spd_class) !== want.ac) wrong.push('ฝั่งไฟสลับควรเป็น class ' + want.ac);

            if (wrong.length) return { level: 'error', title: 'ชนิดของ SPD ไม่ตรงกับตารางที่ 3.2',
                detail: want.label + ' ตารางที่ 3.2 จึงกำหนดให้ใช้ SPD ฝั่งไฟตรง class ' + want.dc +
                        ' และฝั่งไฟสลับ class ' + want.ac + ' แต่ในรายการวัสดุไม่ตรง ' +
                        'ของที่สั่งจะป้องกันไม่ได้ตามที่มาตรฐานกำหนด',
                evidence: ev + ' · ' + want.label,
                fix: wrong.concat(['กด Generate BOM ใหม่หลังแก้ข้อมูลระบบป้องกันฟ้าผ่า ระบบจะเลือกชนิดให้เอง']),
                kb: 'eit-lps', eit: CL };

            return { level: 'ok', title: 'ชนิดของ SPD ตรงกับตารางที่ 3.2',
                detail: want.label + ' จึงใช้ SPD ฝั่งไฟตรง class ' + want.dc +
                        ' และฝั่งไฟสลับ class ' + want.ac +
                        (want.scenario === 's-not-ok'
                            ? ' · กรณีนี้ยังต้องต่อตัวนำโดยตรงเข้าระบบล่อฟ้าด้วย ไม่ใช่ต่อผ่าน SPD อย่างเดียว'
                            : ''),
                evidence: ev, kb: 'eit-lps', eit: CL };
        }
    },

    {
        /* วสท. ข้อ 3.6.2 (1) หน้า 32 · การประสานศักย์ให้เท่ากันทางฟ้าผ่า

           ตัวบทแยกทางเดินไว้สองทางชัดเจน และเป็นคนละวิธีกันจริง ๆ ไม่ใช่แค่ถ้อยคำ
               รักษาระยะแยกได้    ต่อผ่านอุปกรณ์ป้องกันเสิร์จ "เท่านั้น"
               รักษาระยะแยกไม่ได้  ต่อตัวนำ "โดยตรง" เข้าระบบล่อฟ้า "และ" ต่อผ่าน SPD

           ขนาดสายต่อประสานมาจากภาคผนวก จ ซึ่งเป็นข้อแนะนำ ไม่ใช่ข้อบังคับ
           ระดับผลตรวจของส่วนนั้นจึงเป็น warn ไม่ใช่ error */
        id: 'lps-bonding',
        run(d) {
            const L = d.lps || {};
            const ext = String(L.external || '').toLowerCase();
            const CL = eitClause('lpsBonding') || '3.6.2 (1)';

            if (!ext || ext === 'unknown') return { level: 'warn',
                title: 'ยังไม่ได้ระบุว่าอาคารมีระบบป้องกันฟ้าผ่าหรือไม่',
                detail: 'ข้อ 3.6.1 บอกว่าการติดตั้ง PV บนหลังคาเองไม่ได้ทำให้ต้องติดระบบป้องกันฟ้าผ่าเพิ่ม ' +
                        'แต่ถ้าอาคารมีอยู่แล้ว ระบบของ PV ต้องรวมเข้ากับของเดิมอย่างเหมาะสม ' +
                        'และเป็นตัวตัดสินชนิดของ SPD กับขนาดสายต่อประสานศักย์ทั้งงาน',
                evidence: 'ยังไม่มีข้อมูลระบบป้องกันฟ้าผ่าใน DB2 (step3_design_and_layout.lightning_protection)',
                fix: ['ไปที่ขั้นที่ 1 เลือกในช่อง "ระบบป้องกันฟ้าผ่าของอาคาร"',
                      'ถ้าไม่แน่ใจ ให้ดูว่าบนหลังคามีแท่งล่อฟ้าและสายตัวนำลงดินหรือไม่'],
                kb: 'eit-lps', eit: eitClause('lps') || '3.6.1' };

            const bond = d.bom && d.bom.protection ? num(d.bom.protection.bonding_sqmm) : null;
            const wantBond = (global.AscEIT && global.AscEIT.bondingSqmmFor) ? global.AscEIT.bondingSqmmFor(L) : null;

            if (ext === 'none') {
                const ev = 'อาคารไม่มีระบบป้องกันฟ้าผ่าภายนอก · สายต่อประสานศักย์ ' +
                           (bond ? bond + ' ตร.มม.' : 'ยังไม่มีในรายการวัสดุ');
                if (wantBond && bond && bond < wantBond) return { level: 'warn',
                    title: 'สายต่อประสานศักย์เล็กกว่าที่ภาคผนวก จ แนะนำ',
                    detail: 'รูปที่ จ.3 แนะนำสายทองแดง ' + wantBond + ' ตร.มม. สำหรับหลังคาที่ไม่มีระบบป้องกันฟ้าผ่า ' +
                            'ภาคผนวก จ เป็นข้อแนะนำ ไม่ใช่ข้อบังคับ แต่เป็นตัวเลขเดียวที่เล่มนี้ให้ไว้',
                    evidence: ev, fix: ['ใช้สายต่อประสานศักย์อย่างน้อย ' + wantBond + ' ตร.มม.'],
                    kb: 'eit-lps', eit: CL };
                return { level: 'ok', title: 'อาคารไม่มีระบบป้องกันฟ้าผ่า ใช้การประสานศักย์แบบพื้นฐาน',
                    detail: 'ข้อ 3.6.1 ระบุว่าการติดตั้ง PV บนหลังคามีความเสี่ยงถูกฟ้าผ่าโดยตรงค่อนข้างต่ำ ' +
                            'จึงไม่จำเป็นต้องติดระบบป้องกันฟ้าผ่าเพิ่ม เว้นแต่ลักษณะทางกายภาพของอาคาร ' +
                            'เปลี่ยนแปลงไปอย่างมากจากการติดตั้ง ซึ่งต้องให้วิศวกรประเมินเอง',
                    evidence: ev, kb: 'eit-lps', eit: eitClause('lps') || '3.6.1' };
            }

            /* ext === 'yes' */
            const sep = String(L.separation || '').toLowerCase();
            if (sep !== 'ok' && sep !== 'not_ok') return { level: 'warn',
                title: 'อาคารมีระบบป้องกันฟ้าผ่า แต่ยังไม่ได้ประเมินระยะการแยก S',
                detail: 'ข้อ 3.6.2 (1) แยกวิธีประสานศักย์เป็นสองทางตามระยะการแยก ' +
                        'รักษาได้ให้ต่อผ่านอุปกรณ์ป้องกันเสิร์จเท่านั้น ' +
                        'รักษาไม่ได้ต้องต่อตัวนำโดยตรงเข้าระบบป้องกันฟ้าผ่าและต่อผ่านอุปกรณ์ป้องกันเสิร์จด้วย ' +
                        'สองแบบนี้ใช้ของคนละชุดและเดินสายคนละแบบ',
                evidence: 'อาคารมีระบบป้องกันฟ้าผ่าภายนอก แต่ช่องระยะการแยกยังเป็น "ยังไม่ประเมิน"',
                fix: ['ประเมินระยะการแยกตามมาตรฐานการป้องกันฟ้าผ่าของ วสท. ซึ่งเป็นคนละเล่มกับเล่มนี้',
                      'พื้นที่จำกัดบนหลังคาส่วนใหญ่รักษาระยะแยกไม่ได้ ให้ตรวจหน้างานก่อนสรุป'],
                kb: 'eit-lps', eit: CL };

            const ev2 = (sep === 'ok' ? 'รักษาระยะการแยก S ได้' : 'รักษาระยะการแยก S ไม่ได้') +
                        ' · สายต่อประสานศักย์ ' + (bond ? bond + ' ตร.มม.' : 'ยังไม่มีในรายการวัสดุ');

            if (wantBond && bond && bond < wantBond) return { level: 'warn',
                title: 'สายต่อประสานศักย์เล็กกว่าที่ภาคผนวก จ แนะนำ',
                detail: 'รูปที่ จ.4 แนะนำสายทองแดง ' + wantBond + ' ตร.มม. สำหรับหลังคาที่มีระบบป้องกันฟ้าผ่า ' +
                        'ซึ่งใหญ่กว่ากรณีไม่มีล่อฟ้าถึงสี่เท่า เพราะต้องรับกระแสฟ้าผ่าบางส่วนได้',
                evidence: ev2, fix: ['ใช้สายต่อประสานศักย์อย่างน้อย ' + wantBond + ' ตร.มม.'],
                kb: 'eit-lps', eit: CL };

            if (sep === 'not_ok') return { level: 'warn',
                title: 'รักษาระยะการแยกไม่ได้ ต้องต่อตัวนำโดยตรงเข้าระบบป้องกันฟ้าผ่า',
                detail: 'ข้อ 3.6.2 (1) กำหนดว่ากรณีระยะแยกไม่ได้ ให้ใช้วิธีต่อตัวนำโดยตรงเข้ากับระบบป้องกันฟ้าผ่า ' +
                        '"และ" ต่อผ่านอุปกรณ์ป้องกันเสิร์จ ไม่ใช่อย่างใดอย่างหนึ่ง ' +
                        'ภาคผนวก จ.1 อธิบายเหตุผลว่าเพื่อไม่ให้กระแสฟ้าผ่าบางส่วนไหลผ่านส่วนโลหะของ PV array ' +
                        'ข้อนี้เป็นงานหน้างานที่โปรแกรมตรวจให้ไม่ได้ ต้องยืนยันในแบบและตอนตรวจรับ',
                evidence: ev2,
                fix: ['ต่อส่วนโลหะของ PV array เข้ากับระบบป้องกันฟ้าผ่าโดยตรงด้วยสาย ' + (wantBond || 16) + ' ตร.มม.',
                      'ติดตั้ง SPD ตามตารางที่ 3.2 ควบคู่ไปด้วย ไม่ใช่แทนกัน',
                      'เขียนจุดต่อประสานลงในแบบ เพื่อให้ตรวจรับหน้างานได้'],
                kb: 'eit-lps', eit: CL };

            return { level: 'ok', title: 'รักษาระยะการแยกได้ ใช้การต่อผ่านอุปกรณ์ป้องกันเสิร์จ',
                detail: 'ข้อ 3.6.2 (1) กำหนดว่ากรณีระยะแยกได้ ให้ใช้วิธีต่อผ่านอุปกรณ์ป้องกันเสิร์จเท่านั้น ' +
                        'ห้ามต่อตัวนำโดยตรง เพราะจะทำให้กระแสฟ้าผ่าไหลเข้าส่วนโลหะของ PV array โดยไม่จำเป็น',
                evidence: ev2, kb: 'eit-lps', eit: CL };
        }
    },

    {
        /* ระยะการแยก S · เทียบค่าที่คำนวณได้กับระยะจริงบนผัง

           สูตรและค่าสัมประสิทธิ์อยู่ใน asc-lps.js พร้อมที่มาครบ
           กฎนี้ไม่คำนวณเองเลย เรียกโมดูลอย่างเดียว จะได้มีที่มาที่เดียว

           ข้อที่สำคัญที่สุดคือกรณีที่ **ผู้ใช้ตอบขัดกับผลคำนวณ**
           เพราะคำตอบช่องนั้นไปตัดสินชนิดของ SPD ตามตารางที่ 3.2
           ตอบว่ารักษาได้ทั้งที่เรขาคณิตบอกว่าไม่ได้ จะสั่ง SPD ผิดชนิดทั้งงาน */
        id: 'lps-separation',
        run(d) {
            const LP = global.AscLps;
            if (!LP || !LP.separation) return null;          // ไม่ได้โหลดโมดูล ต้องเงียบ
            const L = d.lps || {};
            if (String(L.external || '').toLowerCase() !== 'yes') return null;

            const CL = eitClause('lpsBonding') || '3.6.2 (1)';
            const SRC = 'สูตรและค่าสัมประสิทธิ์จากเอกสารบรรยาย ลือชัย ทองนิล (2566) ' +
                        'ซึ่งอ้างมาตรฐานการป้องกันฟ้าผ่าของ วสท.';

            const need = LP.separation({
                lpl: L.lpl, material: L.separation_material,
                downConductors: L.down_conductor_count, length: L.conductor_length_m
            });

            if (!need.ok) return { level: 'info',
                title: 'ยังคำนวณระยะการแยก S ให้ไม่ได้',
                detail: 'ต้องการอีก ' + need.missing.join(' · ') + ' จึงจะคำนวณ s ได้ ' +
                        'เมื่อคำนวณได้แล้วโปรแกรมจะเทียบกับระยะจริงบนผังให้เอง ' +
                        'แทนที่จะให้ตอบเองว่ารักษาระยะแยกได้หรือไม่',
                evidence: 'อาคารมีระบบป้องกันฟ้าผ่า แต่ข้อมูลสำหรับคำนวณ s ยังไม่ครบ',
                fix: ['กรอกช่องคำนวณระยะการแยก S ในการ์ดระบบป้องกันฟ้าผ่า ขั้นที่ 1',
                      'ชั้นการป้องกัน (LPL) ต้องให้วิศวกรเลือกเอง โปรแกรมประเมินความเสี่ยงให้ไม่ได้'],
                kb: 'eit-lps', eit: CL };

            const rods = Array.isArray(L.air_terminals) ? L.air_terminals : [];
            const said = String(L.separation || '').toLowerCase();
            const evBase = 's ที่ต้องการ ' + need.s + ' ม. · ' + need.working + ' · ' + SRC;

            if (!rods.length) return { level: 'info',
                title: 'คำนวณระยะการแยกได้แล้ว แต่ยังไม่มีเสาล่อฟ้าบนผัง',
                detail: 'ต้องเว้นระยะอย่างน้อย ' + need.s + ' ม. ระหว่างส่วนโลหะของ PV array ' +
                        'กับตัวนำของระบบป้องกันฟ้าผ่า ยังไม่ได้ปักเสาล่อฟ้าลงผัง ' +
                        'จึงเทียบกับระยะจริงให้ไม่ได้ ต้องวัดหน้างานเอง',
                evidence: evBase,
                fix: ['ปักตำแหน่งเสาล่อฟ้าลงบนผังในขั้นที่ 1 แล้วโปรแกรมจะวัดระยะให้',
                      'หรือวัดระยะจริงหน้างานแล้วเทียบกับ ' + need.s + ' ม. ด้วยตัวเอง'],
                kb: 'eit-lps', eit: CL };

            /* หาเสาที่แย่ที่สุด ระยะแยกต้องผ่านทุกจุด ไม่ใช่ผ่านเฉลี่ย */
            let worstGap = null;
            rods.forEach(r => {
                const g = r && r.result ? num(r.result.gap) : null;
                if (g === null) return;
                if (worstGap === null || g < worstGap) worstGap = g;
            });

            if (worstGap === null) return { level: 'info',
                title: 'มีเสาล่อฟ้าบนผัง แต่วัดระยะถึงพื้นที่วางแผงไม่ได้',
                detail: 'อาจยังไม่ได้วาดผืนหลังคาหรือกรอบพื้นที่วางแผง จึงไม่มีอะไรให้วัดระยะถึง',
                evidence: evBase, kb: 'eit-lps', eit: CL };

            const computed = worstGap >= need.s ? 'ok' : 'not_ok';
            const ev = evBase + ' · ระยะจริงที่แคบที่สุด ' + worstGap + ' ม. จากเสา ' + rods.length + ' ต้น';

            /* คำตอบของผู้ใช้ขัดกับผลคำนวณ เป็นข้อที่ต้องดังที่สุด */
            if ((said === 'ok' || said === 'not_ok') && said !== computed) return { level: 'error',
                title: 'คำตอบเรื่องระยะการแยกขัดกับผลคำนวณจากผัง',
                detail: 'ในแบบระบุว่า' + (said === 'ok' ? 'รักษาระยะแยกได้' : 'รักษาระยะแยกไม่ได้') +
                        ' แต่คำนวณจากผังแล้วได้ว่า' + (computed === 'ok' ? 'รักษาได้' : 'รักษาไม่ได้') + ' ' +
                        'คำตอบนี้เป็นตัวตัดสินชนิดของ SPD ตามตารางที่ 3.2 ถ้าตอบผิดจะสั่งของผิดทั้งงาน ' +
                        'ต้องหาข้อสรุปให้ตรงกันก่อน ระยะที่โปรแกรมวัดเป็นระยะถึงขอบพื้นที่วางแผง ' +
                        'ไม่ใช่ระยะถึงชิ้นโลหะที่ใกล้ที่สุดจริง ๆ จึงอาจต่างจากหน้างานได้',
                evidence: ev,
                fix: ['ตรวจตำแหน่งเสาล่อฟ้าบนผังว่าตรงกับหน้างานหรือไม่',
                      'ตรวจความยาวตัวนำ l ที่กรอกไว้ว่าวัดจากจุดที่ถูกต้อง',
                      'ถ้าผังถูกแล้ว ให้แก้คำตอบในช่องรักษาระยะแยกให้ตรงกับผลคำนวณ'],
                kb: 'eit-lps', eit: CL };

            if (computed === 'not_ok') return { level: 'warn',
                title: 'ระยะจริงบนผังน้อยกว่าระยะการแยกที่ต้องการ',
                detail: 'ต้องเว้นอย่างน้อย ' + need.s + ' ม. แต่ระยะที่แคบที่สุดบนผังคือ ' + worstGap + ' ม. ' +
                        'กรณีนี้รักษาระยะแยกไม่ได้ ต้องต่อตัวนำโดยตรงเข้าระบบป้องกันฟ้าผ่า ' +
                        'และใช้ SPD class I ทั้งสองฝั่งตามตารางที่ 3.2 ' +
                        'เป็นเรื่องปกติของหลังคาที่พื้นที่จำกัด ไม่ใช่ความผิดพลาดในการออกแบบ',
                evidence: ev,
                fix: ['ตั้งช่องรักษาระยะแยกเป็น "รักษาไม่ได้" แล้วกด Generate BOM ใหม่',
                      'หรือย้ายเสาล่อฟ้าให้ห่างจากพื้นที่วางแผงอย่างน้อย ' + need.s + ' ม. ถ้าพื้นที่พอ'],
                kb: 'eit-lps', eit: CL };

            return { level: 'ok',
                title: 'ระยะจริงบนผังไม่น้อยกว่าระยะการแยกที่ต้องการ',
                detail: 'ต้องเว้นอย่างน้อย ' + need.s + ' ม. ระยะที่แคบที่สุดบนผังคือ ' + worstGap + ' ม. ' +
                        'จึงรักษาระยะแยกได้ และให้ต่อประสานผ่านอุปกรณ์ป้องกันเสิร์จเท่านั้น ' +
                        'ห้ามต่อตัวนำโดยตรง ตามข้อ 3.6.2 (1)',
                evidence: ev, kb: 'eit-lps', eit: CL };
        }
    },

    {
        /* เขตป้องกันของเสาล่อฟ้า · วิธีมุมป้องกัน ตารางที่ 4.1

           ตารางที่มีถูกตัดมาแค่ h = 1-17 ม. เกินกว่านั้นต้องบอกว่าคำนวณไม่ได้
           ห้ามประมาณต่อ เพราะเส้นโค้งมุมป้องกันไม่เป็นเส้นตรง */
        id: 'lps-zone',
        run(d) {
            const LP = global.AscLps;
            if (!LP || !LP.protectionAngle) return null;
            const L = d.lps || {};
            const rods = Array.isArray(L.air_terminals) ? L.air_terminals : [];
            if (!rods.length) return null;                   // ไม่มีเสา ไม่มีอะไรให้ตรวจ

            const CL = eitClause('lps') || '3.6.1';
            const over = [], zones = [];
            rods.forEach((r, i) => {
                const z = r && r.result ? r.result.zone : null;
                if (!z) return;
                if (z.outOfRange) over.push('ต้นที่ ' + (i + 1) + ' สูง ' + z.h + ' ม.');
                else zones.push('ต้นที่ ' + (i + 1) + ' รัศมี ' + z.radius + ' ม. (มุม ' + z.alpha + ' องศา)');
            });

            if (over.length) return { level: 'warn',
                title: 'มีเสาล่อฟ้าที่สูงเกินช่วงของตารางมุมป้องกันที่มี',
                detail: 'ตารางที่ 4.1 ที่ใช้อยู่ครอบคลุมความสูงแท่งล่อฟ้า 1 ถึง ' + (LP.ANGLE_H_MAX || 17) +
                        ' ม. เท่านั้น เพราะเป็นส่วนที่ตัดมาจากเอกสารอ้างอิง ' +
                        'เสาที่สูงกว่านี้จึงคำนวณเขตป้องกันด้วยวิธีมุมป้องกันให้ไม่ได้ ' +
                        'ต้องเปิดตารางฉบับเต็ม หรือใช้วิธีทรงกลมกลิ้งซึ่งใช้ได้ทุกความสูง',
                evidence: over.join(' · '),
                fix: ['ใช้วิธีทรงกลมกลิ้งรัศมีตามชั้นการป้องกันแทน (I 20 · II 30 · III 45 · IV 60 ม.)',
                      'หรือหาตารางที่ 4.1 ฉบับเต็มจากมาตรฐานการป้องกันฟ้าผ่าของ วสท.'],
                kb: 'eit-lps', eit: CL };

            if (!zones.length) return null;
            return { level: 'info',
                title: 'เขตป้องกันของเสาล่อฟ้าบนผัง',
                detail: 'คำนวณด้วยวิธีมุมป้องกัน โดยวัดความสูงแท่งเทียบกับผิวหลังคาที่จะป้องกัน ' +
                        'ไม่ใช่เทียบระดับพื้นดิน · เขตป้องกันนี้เป็นเพียงรัศมีบนระนาบหลังคา ' +
                        'ยังไม่ได้ตรวจว่าแผงทุกแผ่นอยู่ในเขตหรือไม่ ต้องดูจากวงบนผังเอง',
                evidence: zones.join(' · '),
                kb: 'eit-lps', eit: CL };
        }
    },

    {
        /* วสท. ภาคผนวก จ.2 หน้า 120 · การต่อลงดินของระบบป้องกันฟ้าผ่า

           สองค่าที่เล่มให้ไว้ตรง ๆ  ตัวนำลงดินไม่น้อยกว่า 50 ตร.มม. (จ.2.1)
                                    ความต้านทานดินรวมไม่เกิน 10 โอห์ม (จ.2.2)

           ทั้งสองเป็นค่าที่วัดหรือออกแบบหน้างาน โปรแกรมคำนวณเองไม่ได้
           ทำได้แค่เทียบกับเกณฑ์เมื่อผู้ใช้กรอกมา ไม่กรอกก็ต้องเงียบ ไม่ใช่เดาว่าผ่าน */
        id: 'lps-earth',
        run(d) {
            const L = d.lps || {};
            if (String(L.external || '').toLowerCase() !== 'yes') return null;   // ไม่มีล่อฟ้า ไม่มีอะไรให้ตรวจ

            const CL = eitClause('lpsEarth') || 'ภาคผนวก จ.2';
            const E = global.AscEIT || {};
            const minSq = E.LPS_DOWN_CONDUCTOR_MIN_SQMM || 50;
            const maxOhm = E.LPS_EARTH_RESISTANCE_MAX_OHM || 10;
            const sq  = num(L.down_conductor_sqmm);
            const ohm = num(L.earth_resistance_ohm);

            if (!sq && !ohm) return { level: 'info',
                title: 'ยังไม่มีผลวัดระบบรากสายดินของระบบป้องกันฟ้าผ่า',
                detail: 'ภาคผนวก จ.2 แนะนำตัวนำลงดินแต่ละตัวไม่น้อยกว่า ' + minSq + ' ตร.มม. ' +
                        'และความต้านทานดินรวมไม่เกิน ' + maxOhm + ' โอห์ม ก่อนต่อประสานกับระบบสาธารณูปโภคอื่น ' +
                        'สองค่านี้วัดหรือออกแบบหน้างาน โปรแกรมคำนวณให้ไม่ได้',
                evidence: 'อาคารมีระบบป้องกันฟ้าผ่า แต่ยังไม่ได้กรอกขนาดตัวนำลงดินและผลวัดความต้านทานดิน',
                fix: ['วัดความต้านทานดินของระบบป้องกันฟ้าผ่าแล้วกรอกในขั้นที่ 1',
                      'กรอกขนาดตัวนำลงดินที่ใช้จริง เพื่อให้ผลตรวจและเอกสารส่งมอบมีหลักฐาน'],
                kb: 'eit-lps', eit: CL };

            const bad = [], ev = [];
            if (sq)  { ev.push('ตัวนำลงดิน ' + sq + ' ตร.มม.');  if (sq < minSq)   bad.push('ตัวนำลงดินเล็กกว่า ' + minSq + ' ตร.มม.'); }
            if (ohm) { ev.push('ความต้านทานดิน ' + ohm + ' โอห์ม'); if (ohm > maxOhm) bad.push('ความต้านทานดินเกิน ' + maxOhm + ' โอห์ม'); }

            if (bad.length) return { level: 'warn',
                title: 'ระบบรากสายดินของระบบป้องกันฟ้าผ่าไม่ถึงเกณฑ์ที่แนะนำ',
                detail: bad.join(' และ ') + ' · ภาคผนวก จ.2 เป็นข้อแนะนำ ไม่ใช่ข้อบังคับ ' +
                        'แต่เป็นเกณฑ์เดียวที่เล่มนี้ให้ไว้ และมีผลโดยตรงต่อแรงดันช่วงก้าวกับแรงดันสัมผัส ' +
                        'รวมถึงความเสี่ยงวาบไฟด้านข้างไปยังส่วนโลหะที่อยู่ใกล้',
                evidence: ev.join(' · '),
                fix: (sq && sq < minSq ? ['เปลี่ยนตัวนำลงดินเป็นขนาดไม่น้อยกว่า ' + minSq + ' ตร.มม.'] : [])
                     .concat(ohm && ohm > maxOhm ? ['เพิ่มแท่งรากสายดินหรือปรับปรุงระบบรากสายดินให้ความต้านทานลดลงเหลือไม่เกิน ' + maxOhm + ' โอห์ม'] : []),
                kb: 'eit-lps', eit: CL };

            return { level: 'ok', title: 'ระบบรากสายดินของระบบป้องกันฟ้าผ่าอยู่ในเกณฑ์',
                detail: 'ผ่านเกณฑ์ที่ภาคผนวก จ.2 แนะนำไว้ ' +
                        (sq ? 'ตัวนำลงดินไม่น้อยกว่า ' + minSq + ' ตร.มม. ' : '') +
                        (ohm ? 'และความต้านทานดินไม่เกิน ' + maxOhm + ' โอห์ม' : ''),
                evidence: ev.join(' · '), kb: 'eit-lps', eit: CL };
        }
    },

    {
        /* วสท. ข้อ 4.3.6 และภาคผนวก ณ หน้า 133 · พิกัดนำกระแสของสายฝั่งไฟตรง

           การเลือกสายต้องผ่านสองด่าน หน้าออกแบบทำด่านแรกแล้ว คือแรงดันตก
           ด่านที่สองคือพิกัดกระแสต้องไม่ต่ำกว่าอุปกรณ์ป้องกัน ซึ่งยังไม่มีใครตรวจ

           เทียบด้วยตารางสาย PVC 70 °C ซึ่งเป็นการเทียบแบบอนุรักษ์นิยม เพราะสาย PV1-F
           ทน 90 °C และมีพิกัดสูงกว่า จึงคืนเป็น warn ไม่ใช่ error */
        id: 'dc-cable-ampacity',
        run(d) {
            const sq  = num(d.bom.calculated_sizing && d.bom.calculated_sizing.pv_cable_sqmm);
            const brk = num(d.bom.protection && d.bom.protection.dc_breaker_amp);
            if (!sq || !brk) return null;
            const E = global.AscEIT;
            const amp = (E && E.ampacity) ? E.ampacity(sq) : null;
            const CL  = eitClause('cableDc') || '4.3.6 · ภาคผนวก ณ';
            const rise = (E && E.ROOF_CONDUIT_TEMP_RISE_C) || 33;
            if (amp === null) return null;

            const ev = 'สาย ' + fmt(sq, 1) + ' ตร.มม. พิกัดอ้างอิง ' + fmt(amp, 0) +
                       ' A (ทองแดง PVC 70 °C ในท่อ ที่ 40 °C) · อุปกรณ์ป้องกัน ' + fmt(brk, 0) + ' A';
            const hot = 'ภาคผนวก ณ ระบุว่าท่อที่วางชิดหลังคา คือห่างน้อยกว่า 1 นิ้ว ทำให้อุณหภูมิ' +
                        'โดยรอบของสายเพิ่มอีก ' + rise + ' °C ซึ่งกินพิกัดกระแสหายไปมาก';

            if (amp < brk) return { level: 'warn', title: 'พิกัดกระแสของสายฝั่งไฟตรงอาจต่ำกว่าอุปกรณ์ป้องกัน',
                detail: 'พิกัดอ้างอิงของสาย ' + fmt(amp, 0) + ' A ต่ำกว่าอุปกรณ์ป้องกัน ' + fmt(brk, 0) +
                        ' A ซึ่งแปลว่าสายอาจร้อนเกินก่อนที่ฟิวส์จะตัด · ตัวเลขนี้เทียบจากตารางสาย PVC 70 °C ' +
                        'ส่วนสาย PV1-F ที่ใช้จริงทน 90 °C และมีพิกัดสูงกว่า จึงต้องเปิดตารางของสายที่ใช้จริงยืนยัน · ' + hot,
                evidence: ev,
                fix: ['เปิดตารางพิกัดกระแสของสาย PV1-F รุ่นที่ใช้ แล้วยืนยันว่าไม่ต่ำกว่า ' + fmt(brk, 0) + ' A',
                      'ถ้าไม่พอ ให้เพิ่มขนาดสาย หรือลดพิกัดอุปกรณ์ป้องกันลงเท่าที่มาตรฐานยอมให้',
                      'ยกท่อให้ห่างจากผิวหลังคาเกิน 1 นิ้ว ซึ่งถูกกว่าการเพิ่มขนาดสาย'],
                kb: 'eit-dc-cable', eit: CL };

            return { level: 'ok', title: 'พิกัดกระแสของสายฝั่งไฟตรงไม่ต่ำกว่าอุปกรณ์ป้องกัน',
                detail: fmt(amp, 0) + ' A ไม่ต่ำกว่า ' + fmt(brk, 0) + ' A · ยังต้องดูอุณหภูมิด้วย เพราะ' + hot,
                evidence: ev, kb: 'eit-dc-cable', eit: CL };
        }
    },

    {
        /* วสท. ข้อ 4.1 (4) หน้า 35 · อุปกรณ์ที่ติดตั้งภายนอกต้องมีพิกัดไม่ต่ำกว่า IP54

           ดาต้าชีตเขียนพิกัด IP ไว้หลายรูปแบบ IP66 IP65 และ IP 66
           จึงต้องดึงตัวเลขด้วยตัวช่วยของ asc-eit.js ไม่ใช่ parseFloat */
        id: 'ip-rating',
        run(d) {
            const E = global.AscEIT;
            const parse = (E && E.parseIP) ? E.parseIP : (t => {
                const m = String(t || '').match(/IP\s*(\d)\s*(\d)/i);
                return m ? parseInt(m[1] + m[2], 10) : null;
            });
            const MIN = (E && E.MIN_IP_OUTDOOR) || 54;
            const CL  = eitClause('ip') || '4.1 (4)';

            const devs = [
                { name: 'อินเวอร์เตอร์ 1', o: d.inv1 },
                { name: 'อินเวอร์เตอร์ 2', o: d.inv2 },
                { name: 'ออปติไมเซอร์',    o: d.opt },
                { name: 'แบตเตอรี่',       o: d.bat || {} }
            ].filter(x => x.o && (x.o.Model_Name || x.o.model))
             .map(x => ({ name: x.name, model: x.o.Model_Name || x.o.model, ip: parse(x.o.IP_Rating) }))
             .filter(x => x.ip !== null);

            if (!devs.length) return null;
            const bad = devs.filter(x => x.ip < MIN);
            const ev = devs.map(x => x.name + ' IP' + x.ip).join(' · ');

            if (bad.length) return { level: 'warn', title: 'อุปกรณ์บางตัวมีพิกัด IP ต่ำกว่าเกณฑ์สำหรับติดตั้งภายนอก',
                detail: bad.map(x => x.name + ' (' + x.model + ') พิกัด IP' + x.ip).join(' · ') +
                        ' ซึ่งต่ำกว่า IP' + MIN + ' ที่มาตรฐานกำหนดสำหรับอุปกรณ์ติดตั้งภายนอก ' +
                        'ถ้าติดตั้งในที่ร่มมิดชิดก็ใช้ได้ แต่ต้องระบุไว้ในแบบ',
                evidence: ev,
                fix: ['ย้ายไปติดตั้งในที่ร่มที่กันฝนและฝุ่นได้ แล้วระบุไว้ในแบบ',
                      'หรือเปลี่ยนเป็นรุ่นที่มีพิกัดตั้งแต่ IP' + MIN + ' ขึ้นไป'],
                kb: 'eit-labels', eit: CL };

            return { level: 'ok', title: 'พิกัด IP ของอุปกรณ์ผ่านเกณฑ์ติดตั้งภายนอก',
                detail: 'ทุกตัวมีพิกัดตั้งแต่ IP' + MIN + ' ขึ้นไป', evidence: ev, eit: CL };
        }
    },

    {
        /* วสท. บทที่ 6 หน้า 81-86 · ป้ายและเอกสาร

           ป้ายเป็นข้อบังคับ และเป็นรายการที่หายไปจากใบเสนอราคาบ่อยที่สุด
           แล้วไปโผล่เป็นค่าใช้จ่ายหน้างาน */
        id: 'labels',
        run(d) {
            const p = d.bom.protection;
            if (!p) return null;
            const CL  = eitClause('label') || '6.3-6.5';
            const qty = num(p.signage_sets);
            const hasBat = num(d.counts.batQty, 0) > 0;

            const list = ['ป้ายแจ้งว่าอาคารมีระบบผลิตไฟฟ้าพลังงานแสงอาทิตย์ ที่จุดเข้าถึงหลัก',
                          'ป้ายที่อุปกรณ์ตัดวงจรทุกตัว ระบุว่าตัดอะไร และฝั่งใดยังมีแรงดันค้าง',
                          'ป้ายจุดสั่งหยุดฉุกเฉิน หรือ rapid shutdown ถ้าระบบมี'];
            if (hasBat) list.push('ป้ายเตือนสำหรับระบบกักเก็บพลังงานแบตเตอรี่');

            if (!qty) return { level: 'warn', title: 'ยังไม่มีป้ายในรายการวัสดุ ทั้งที่มาตรฐานบังคับ',
                detail: 'ป้ายไม่ใช่ของแถม เป็นสิ่งเดียวที่บอกเจ้าหน้าที่ดับเพลิงและช่างที่มาซ่อมทีหลัง ' +
                        'ว่าอาคารนี้ตัดเบรกเกอร์เมนแล้วยังมีไฟอยู่' +
                        (hasBat ? ' โครงการนี้มีแบตเตอรี่ จึงต้องมีป้ายเตือน BESS เพิ่มด้วย' : ''),
                evidence: 'ไม่พบ signage_sets ใน engineering_and_bom.protection' +
                          (hasBat ? ' · โครงการมีแบตเตอรี่ ' + fmt(num(d.counts.batQty), 0) + ' ชุด' : ''),
                fix: list.map(x => 'ต้องมี: ' + x).concat(['กด Generate BOM ใหม่ ระบบจะคำนวณจำนวนป้ายให้']),
                kb: 'eit-labels', eit: CL };

            return { level: 'ok', title: 'มีป้ายในรายการวัสดุแล้ว',
                detail: 'รวม ' + fmt(qty, 0) + ' ป้าย ครอบคลุม ' + list.length + ' ประเภท' +
                        (hasBat ? ' รวมป้ายเตือนระบบกักเก็บพลังงาน' : ''),
                evidence: 'signage_sets = ' + fmt(qty, 0), kb: 'eit-labels', eit: CL };
        }
    },

    {
        /* วสท. ข้อ 4.3.1 (1) หน้า 36 · มอดูลที่แรงดันเกิน 50 V DC ควรมีไดโอดบายพาส

           ระดับเป็น info เท่านั้นโดยตั้งใจ เพราะในคลังดาต้าชีต 12 จาก 35 รุ่น
           มีค่าเป็น 0 ซึ่งแปลว่า "เอกสารไม่ระบุ" ไม่ใช่ "ไม่มีไดโอด"
           ถ้าตั้งเป็น warn จะกลายเป็นเตือนผิดหนึ่งในสามของคลัง แล้วผู้ใช้จะเลิกเชื่อคำเตือน */
        id: 'bypass-diode',
        run(d) {
            const voc = num(d.pv.Voc_V);
            if (!voc) return null;
            const E = global.AscEIT;
            const TH = (E && E.BYPASS_DIODE_V_THRESHOLD) || 50;
            const CL = eitClause('bypassDiode') || '4.3.1 (1)';
            if (voc <= TH) return null;                 // ต่ำกว่าเกณฑ์ ไม่ต้องพูดถึง

            const n = num(d.pv.Number_of_Bypass_Diodes);
            const ev = 'Voc ' + fmt(voc) + ' V เกิน ' + TH + ' V · ดาต้าชีตระบุไดโอดบายพาส ' +
                       (n ? fmt(n, 0) + ' ตัว' : 'เป็น 0 หรือไม่ระบุ');

            if (!n) return { level: 'info', title: 'ดาต้าชีตไม่ได้ระบุจำนวนไดโอดบายพาสของแผง',
                detail: 'มาตรฐานกำหนดว่ามอดูลที่แรงดันเกิน ' + TH + ' V DC ควรมีไดโอดบายพาสภายใน ' +
                        'ค่า 0 ในดาต้าชีตชุดนี้แปลว่าเอกสารไม่ได้ระบุ ไม่ได้แปลว่าแผงไม่มีไดโอด ' +
                        'แผงที่ผลิตขายทั่วไปมีไดโอดมาให้อยู่แล้ว ข้อนี้จึงเป็นการชวนให้ไปยืนยัน ไม่ใช่คำเตือน',
                evidence: ev,
                fix: ['เปิดเอกสารผู้ผลิตหาหัวข้อ Bypass diodes แล้วกรอกลงฟิลด์ Number_of_Bypass_Diodes'],
                kb: 'shading-loss', eit: CL };

            return { level: 'ok', title: 'แผงมีไดโอดบายพาสตามที่มาตรฐานกำหนด',
                detail: fmt(n, 0) + ' ตัว สำหรับมอดูลที่แรงดันเกิน ' + TH + ' V DC',
                evidence: ev, kb: 'shading-loss', eit: CL };
        }
    },

    {
        id: 'transformer',
        run(d) {
            const ind = d.industrial || {};
            const kva = num(ind.transformerRatingKva) * Math.max(num(ind.transformerQty, 1), 1);
            const ac = num(d.inv1.Rated_AC_Output_Power_kW, 0) * Math.max(num(d.inv1.qty, 1), 1)
                     + num(d.inv2.Rated_AC_Output_Power_kW, 0) * num(d.inv2.qty, 0);
            if (!kva || !ac) return null;
            const pct = ac / kva * 100;
            const ev = 'กำลังฝั่งไฟสลับ ' + fmt(ac, 1) + ' kW ÷ หม้อแปลง ' + fmt(kva, 0) + ' kVA = ' + fmt(pct, 1) + ' %';
            if (pct > 100) return { level: 'error', title: 'กำลังที่จ่ายออกเกินพิกัดหม้อแปลง',
                detail: 'ใช้ไปแล้ว ' + fmt(pct, 1) + ' % ของพิกัด หม้อแปลงจะร้อนเกินและการไฟฟ้าจะไม่อนุมัติการเชื่อมต่อ',
                evidence: ev, fix: ['ลดขนาดระบบ หรือเปลี่ยนหม้อแปลงให้ใหญ่ขึ้น'], kb: 'transformer' };
            if (pct > 80) return { level: 'warn', title: 'กำลังที่จ่ายออกเกิน 80 % ของพิกัดหม้อแปลง',
                detail: 'ใช้ไป ' + fmt(pct, 1) + ' % แนวปฏิบัติทั่วไปคือไม่ควรเกิน 80 % เพื่อเผื่อโหลดปกติและความร้อนสะสม',
                evidence: ev, fix: ['ตรวจกับการไฟฟ้าว่ายอมรับได้หรือไม่ก่อนสั่งอุปกรณ์'], kb: 'transformer' };
            return { level: 'ok', title: 'ขนาดหม้อแปลงรองรับได้',
                detail: 'ใช้ไป ' + fmt(pct, 1) + ' % ของพิกัด', evidence: ev, kb: 'transformer' };
        }
    },

    {
        id: 'grid-code',
        run(d) {
            const yes = v => String(v).toLowerCase() === 'true';
            const anti = d.inv1.Active_Anti_Islanding, lvrt = d.inv1.LVRT_HVRT_Supported;
            if (anti === undefined && lvrt === undefined) return null;
            const ev = 'Anti-islanding: ' + (anti === undefined ? 'ไม่ระบุ' : anti) +
                       ' · LVRT/HVRT: ' + (lvrt === undefined ? 'ไม่ระบุ' : lvrt);
            if (anti !== undefined && !yes(anti)) return { level: 'error', title: 'อินเวอร์เตอร์ไม่มีระบบป้องกันการจ่ายไฟขณะไฟดับ',
                detail: 'Anti-islanding เป็นข้อบังคับทุกกรณี เพื่อความปลอดภัยของเจ้าหน้าที่ที่ทำงานบนสายขณะไฟดับ จะไม่ได้รับอนุมัติให้เชื่อมต่อ',
                evidence: ev, fix: ['เปลี่ยนเป็นอินเวอร์เตอร์รุ่นที่อยู่ในรายชื่อที่การไฟฟ้ารับรอง'], kb: 'grid-code' };
            if (lvrt !== undefined && !yes(lvrt)) return { level: 'warn', title: 'อินเวอร์เตอร์ไม่รองรับ LVRT/HVRT',
                detail: 'จำเป็นสำหรับระบบขนาดใหญ่ ตรวจกับการไฟฟ้าว่าขนาดระบบนี้ต้องการหรือไม่',
                evidence: ev, fix: ['ตรวจข้อกำหนดของการไฟฟ้าสำหรับขนาดระบบนี้'], kb: 'grid-code' };
            return { level: 'ok', title: 'อินเวอร์เตอร์ผ่านข้อกำหนดพื้นฐานของการไฟฟ้า', detail: '', evidence: ev, kb: 'grid-code' };
        }
    },

    {
        id: 'phase',
        run(d) {
            const ph = String(d.inv1.Phase_Type || '');
            const ac = num(d.inv1.Rated_AC_Output_Power_kW, 0) * Math.max(num(d.inv1.qty, 1), 1);
            if (!ph || !ac) return null;
            const single = /1[\s-]*phase|single/i.test(ph);
            const ev = 'ชนิดเฟส ' + ph + ' · กำลังฝั่งไฟสลับรวม ' + fmt(ac, 1) + ' kW';
            if (single && ac > 5) return { level: 'warn', title: 'ระบบหนึ่งเฟสแต่ขนาดเกิน 5 กิโลวัตต์',
                detail: 'โดยทั่วไปการไฟฟ้าจำกัดระบบหนึ่งเฟสไว้ไม่เกิน 5 กิโลวัตต์ ใหญ่กว่านั้นต้องใช้สามเฟส',
                evidence: ev, fix: ['เปลี่ยนเป็นอินเวอร์เตอร์สามเฟส หรือตรวจข้อกำหนดกับการไฟฟ้าในพื้นที่'], kb: 'grid-code' };
            return { level: 'ok', title: 'ชนิดเฟสสอดคล้องกับขนาดระบบ', detail: ph, evidence: ev, kb: 'grid-code' };
        }
    },

    {
        id: 'roof-load',
        run(d) {
            const w = num(d.pv.Weight_kg), n = num(d.counts.totalPanels);
            const area = d.polys.reduce((s, p) => s + num(p.area, 0), 0);
            if (!w || !n || !area) return null;
            const panelLoad = w * n / area;
            const MOUNT = 4;                              // โครงยึดโดยประมาณ 3–6 กก./ตร.ม.
            const total = panelLoad + MOUNT;
            const ev = 'แผง ' + fmt(w, 1) + ' กก. × ' + n + ' แผ่น ÷ ' + fmt(area, 0) + ' ตร.ม. = ' +
                       fmt(panelLoad, 1) + ' + โครงยึดประมาณ ' + MOUNT + ' = ' + fmt(total, 1) + ' กก./ตร.ม.';
            const common = ['ให้วิศวกรโครงสร้างตรวจสอบและรับรอง โดยเฉพาะอาคารเก่าหรืออาคารที่เคยดัดแปลง',
                            'น้ำหนักไม่ได้กระจายสม่ำเสมอ จุดที่ขายึดถ่ายลงแปรับแรงเป็นจุด ต้องตรวจแยกจากค่าเฉลี่ย'];
            if (total > 25) return { level: 'error', title: 'น้ำหนักที่เพิ่มบนหลังคาสูงมาก',
                detail: fmt(total, 1) + ' กก./ตร.ม. เกินเกณฑ์คัดกรอง 25 กก./ตร.ม. โดยทั่วไปต้องเสริมโครงสร้าง',
                evidence: ev, fix: ['เสริมโครงสร้างรองรับ', 'หรือลดจำนวนแผง'].concat(common), kb: 'roof-load' };
            if (total > 15) return { level: 'warn', title: 'น้ำหนักที่เพิ่มบนหลังคาต้องให้วิศวกรโครงสร้างตรวจ',
                detail: fmt(total, 1) + ' กก./ตร.ม. อยู่ในช่วงที่ต้องตรวจสอบก่อน',
                evidence: ev, fix: common, kb: 'roof-load' };
            return { level: 'ok', title: 'น้ำหนักที่เพิ่มบนหลังคาอยู่ในเกณฑ์คัดกรอง',
                detail: fmt(total, 1) + ' กก./ตร.ม. ต่ำกว่า 15 ซึ่งหลังคาเหล็กรีดลอนตามมาตรฐานมักรับได้ แต่ยังต้องให้วิศวกรโครงสร้างรับรอง',
                evidence: ev, kb: 'roof-load' };
        }
    },

    {
        id: 'inverter-eff',
        run(d) {
            const used = num(d.simParams.invEfficiency), max = num(d.inv1.Max_Efficiency_Pct);
            const euro = num(d.inv1.Euro_CEC_Efficiency_Pct);
            if (!used || !max) return null;
            const ev = 'ค่าที่ใช้จำลอง ' + fmt(used, 2) + ' % · สูงสุดตามสเปก ' + fmt(max, 2) + ' %' +
                       (euro ? ' · ถ่วงน้ำหนัก ' + fmt(euro, 2) + ' %' : '');
            if (used > max) return { level: 'error', title: 'ประสิทธิภาพอินเวอร์เตอร์ที่ใช้จำลองสูงกว่าค่าสูงสุดตามสเปก',
                detail: 'กรอกไว้ ' + fmt(used, 2) + ' % ซึ่งสูงกว่าค่าสูงสุด ' + fmt(max, 2) + ' % เป็นไปไม่ได้ทางกายภาพ ตัวเลขผลผลิตในรายงานจะสูงกว่าความเป็นจริง',
                evidence: ev,
                fix: [euro ? 'ใช้ค่าถ่วงน้ำหนัก ' + fmt(euro, 2) + ' % ซึ่งเป็นค่าที่ควรใช้ในการจำลอง'
                           : 'ลดลงมาไม่เกินค่าสูงสุด และควรใช้ค่าถ่วงน้ำหนัก (Euro หรือ CEC) แทน'],
                kb: 'inverter-efficiency' };
            if (euro && used > euro + 0.5) return { level: 'warn', title: 'ใช้ประสิทธิภาพอินเวอร์เตอร์สูงกว่าค่าถ่วงน้ำหนัก',
                detail: 'ค่าที่ควรใช้ในการจำลองคือค่าถ่วงน้ำหนัก ' + fmt(euro, 2) + ' % ซึ่งสะท้อนการใช้งานจริง',
                evidence: ev, fix: ['เปลี่ยนมาใช้ ' + fmt(euro, 2) + ' %'], kb: 'inverter-efficiency' };
            return { level: 'ok', title: 'ประสิทธิภาพอินเวอร์เตอร์ที่ใช้จำลองสมเหตุสมผล',
                detail: fmt(used, 2) + ' %', evidence: ev, kb: 'inverter-efficiency' };
        }
    },

    {
        id: 'wiring-loss',
        run(d) {
            const w = num(d.simParams.wiringLoss);
            if (w === null) return null;
            const dc = num(d.bom.distances && d.bom.distances.dc_m);
            const ev = 'ค่าสูญเสียในสายที่กรอก ' + fmt(w, 2) + ' %' + (dc ? ' · ระยะสายไฟตรงรวม ' + fmt(dc, 0) + ' ม.' : '');
            if (w > 3) return { level: 'warn', title: 'ค่าสูญเสียในสายสูง สายอาจเล็กเกินไป',
                detail: fmt(w, 2) + ' % สูงกว่าเกณฑ์ที่ยอมรับกันคือไม่เกิน 3 % การเพิ่มขนาดสายมักคุ้มกว่าการยอมสูญเสียตลอด 25 ปี',
                evidence: ev, fix: ['เพิ่มขนาดสาย หรือลดระยะเดินสายโดยย้ายตำแหน่งตู้ให้ใกล้ขึ้น'], kb: 'wiring-loss' };
            if (w < 0.3 && dc && dc > 500) return { level: 'warn', title: 'ค่าสูญเสียในสายต่ำผิดปกติเมื่อเทียบกับระยะเดินสาย',
                detail: 'ระยะสายรวม ' + fmt(dc, 0) + ' ม. แต่ตั้งค่าสูญเสียไว้เพียง ' + fmt(w, 2) + ' % ตัวเลขผลผลิตจะสูงเกินจริง',
                evidence: ev, fix: ['ตรวจค่าที่กรอกให้สอดคล้องกับระยะและขนาดสายจริง'], kb: 'wiring-loss' };
            return { level: 'ok', title: 'ค่าสูญเสียในสายอยู่ในเกณฑ์', detail: fmt(w, 2) + ' %', evidence: ev, kb: 'wiring-loss' };
        }
    },

    {
        id: 'uncertainty',
        run(d) {
            const m = num(d.simParams.uncertMeteo), e = num(d.simParams.uncertEquip);
            if (m === null && e === null) return null;
            const ev = 'ความแปรปรวนสภาพอากาศ ' + fmt(m, 1) + ' % · ความคลาดเคลื่อนอุปกรณ์ ' + fmt(e, 1) + ' %';
            if (!m && !e) return { level: 'warn', title: 'ค่าความไม่แน่นอนเป็นศูนย์ ทำให้ P90 ไม่มีความหมาย',
                detail: 'ถ้าไม่ใส่ค่าความไม่แน่นอน ตัวเลข P90 จะเท่ากับ P50 ซึ่งจะถูกตั้งคำถามทันทีเมื่อยื่นขอสินเชื่อ',
                evidence: ev, fix: ['ใส่ความแปรปรวนสภาพอากาศ 3–6 % และความคลาดเคลื่อนอุปกรณ์ 2–3 %'], kb: 'uncertainty' };
            if (m !== null && (m < 2 || m > 8)) return { level: 'info', title: 'ค่าความแปรปรวนสภาพอากาศอยู่นอกช่วงที่พบทั่วไป',
                detail: 'ค่าที่ใช้กันทั่วไปคือ 3–6 % ค่าที่ตั้งไว้คือ ' + fmt(m, 1) + ' %',
                evidence: ev, kb: 'uncertainty' };
            return { level: 'ok', title: 'ค่าความไม่แน่นอนอยู่ในช่วงที่ใช้กันทั่วไป', detail: ev, evidence: ev, kb: 'uncertainty' };
        }
    },

    {
        id: 'roof-usage',
        run(d) {
            const n = num(d.counts.totalPanels);
            const pw = num(d.pv.Width_mm), pl = num(d.pv.Length_mm);
            const area = d.polys.reduce((s, p) => s + num(p.area, 0), 0);
            if (!n || !pw || !pl || !area) return null;
            const pvArea = n * (pw / 1000) * (pl / 1000);
            const pct = pvArea / area * 100;
            const ev = 'พื้นที่แผงรวม ' + fmt(pvArea, 0) + ' ตร.ม. ÷ พื้นที่หลังคา ' + fmt(area, 0) + ' ตร.ม. = ' + fmt(pct, 1) + ' %';
            if (pct < 35) return { level: 'info', title: 'ยังใช้พื้นที่หลังคาไม่มาก',
                detail: 'ใช้ไป ' + fmt(pct, 1) + ' % ถ้าไม่ได้ตั้งใจแบ่งเฟสหรือติดขัดสิ่งกีดขวาง ยังเพิ่มแผงได้อีก',
                evidence: ev, fix: ['ตรวจว่ามีกรอบพื้นที่วางแผงหรือสิ่งกีดขวางที่จำกัดไว้เกินจำเป็นหรือไม่'], kb: 'pvzone' };
            return { level: 'ok', title: 'การใช้พื้นที่หลังคาอยู่ในเกณฑ์ปกติ',
                detail: 'ใช้ไป ' + fmt(pct, 1) + ' % ของพื้นที่หลังคา', evidence: ev, kb: 'pvzone' };
        }
    },

    {
        id: 'walkway',
        run(d) {
            const area = d.polys.reduce((s, p) => s + num(p.area, 0), 0);
            const wk = num(d.bom.mounting_structure && d.bom.mounting_structure.walkway_sqm);
            if (!area || wk === null) return null;
            const ev = 'ทางเดินบนหลังคา ' + fmt(wk, 0) + ' ตร.ม. จากพื้นที่หลังคา ' + fmt(area, 0) + ' ตร.ม.';
            if (area > 500 && wk <= 0) return { level: 'warn', title: 'หลังคาขนาดใหญ่แต่ไม่มีทางเดิน',
                detail: 'พื้นที่ ' + fmt(area, 0) + ' ตร.ม. ควรมีทางเดินสำหรับตรวจสอบ บำรุงรักษา และการเข้าถึงเพื่อดับเพลิง',
                evidence: ev, fix: ['วาดทางเดินในหน้าออกแบบ ด้วยโหมดวาดทางเดิน'], kb: 'edge-setback' };
            return { level: 'ok', title: 'มีทางเดินบนหลังคาแล้ว', detail: fmt(wk, 0) + ' ตร.ม.', evidence: ev, kb: 'edge-setback' };
        }
    },

    /* ---- ความครบถ้วนของข้อมูล ---- */
    {
        id: 'coords',
        run(d) {
            const parts = d.coords.split(',').map(s => parseFloat(s));
            const ok = parts.length === 2 && isFinite(parts[0]) && isFinite(parts[1]);
            if (!ok) return { level: 'error', title: 'ไม่มีพิกัดที่ตั้งโครงการ',
                detail: 'การคำนวณมุมดวงอาทิตย์ เงาบัง และการดึงข้อมูลรังสีดวงอาทิตย์ ต้องใช้พิกัด ผลที่ได้จะไม่ตรงกับไซต์จริง',
                evidence: 'coordinates = "' + d.coords + '"',
                fix: ['กลับไปที่หน้าออกแบบ ค้นหาตำแหน่งไซต์บนแผนที่ แล้วส่งออก DB2 ใหม่'], kb: 'file-flow' };
            if (parts[0] < 5 || parts[0] > 21 || parts[1] < 96 || parts[1] > 106)
                return { level: 'warn', title: 'พิกัดอยู่นอกประเทศไทย',
                    detail: 'ละติจูด ' + fmt(parts[0], 4) + ' ลองจิจูด ' + fmt(parts[1], 4) + ' ถ้าไม่ใช่โครงการต่างประเทศ แสดงว่าพิกัดผิด',
                    evidence: d.coords, fix: ['ตรวจตำแหน่งบนแผนที่ในหน้าออกแบบ'], kb: 'file-flow' };
            return { level: 'ok', title: 'มีพิกัดที่ตั้งโครงการครบ',
                detail: fmt(parts[0], 4) + ', ' + fmt(parts[1], 4), evidence: '', kb: 'file-flow' };
        }
    },

    {
        id: 'mdb',
        run(d) {
            if (!d.mapFeatures.length) return null;
            const has = d.mapFeatures.some(f => f.properties && f.properties.drawMode === 'mdb');
            if (!has) return { level: 'warn', title: 'ยังไม่ได้วางหมุดตู้ MDB',
                detail: 'ระยะเดินสายไฟฟ้ากระแสตรงและกระแสสลับคำนวณจากตำแหน่งตู้ ถ้าไม่มีหมุด ปริมาณสายและราคาในใบรายการวัสดุจะไม่แม่นยำ',
                evidence: 'ไม่พบวัตถุชนิด mdb ในผัง',
                fix: ['กลับไปที่หน้าออกแบบ เลือกโหมดวางหมุด MDB แล้ววางที่ตำแหน่งตู้จริง'], kb: 'file-flow' };
            return { level: 'ok', title: 'วางหมุดตู้ MDB แล้ว', detail: '', evidence: '', kb: 'file-flow' };
        }
    },

    {
        id: 'horizon',
        run(d) {
            if (!d.polys.length) return null;
            const withHz = d.polys.filter(p => p.horizonProfile && String(p.horizonProfile).length > 5).length;
            const siteHz = String(d.simParams.horizonProfile || '').length > 5;
            if (!withHz && !siteHz) return { level: 'info', title: 'ยังไม่มีข้อมูลสิ่งกีดขวางรอบไซต์',
                detail: 'การวิเคราะห์เงาบังจะคิดว่าฟ้าโล่งทุกทิศ ซึ่งให้ผลดีเกินจริงถ้าหน้างานมีอาคารข้างเคียง ต้นไม้ หรือภูเขา',
                evidence: 'ไม่พบเส้นขอบฟ้าทั้งรายหลังคาและค่ากลางของไซต์',
                fix: ['ใช้เครื่องมือต้นไม้ในหน้าออกแบบ เพื่อให้ระบบสร้างเส้นขอบฟ้ารายหลังคาให้เอง',
                      'หรือกรอกเส้นขอบฟ้าเองที่ช่อง Far Horizon Profile'], kb: 'shading-loss' };
            return { level: 'ok', title: 'มีข้อมูลสิ่งกีดขวางสำหรับวิเคราะห์เงา',
                detail: withHz ? withHz + ' หลังคามีเส้นขอบฟ้าของตัวเอง' : 'ใช้ค่ากลางของไซต์', evidence: '', kb: 'shading-loss' };
        }
    },

    {
        /* แบตเตอรี่กับอินเวอร์เตอร์ต้องต่อกันได้จริง

           ข้อนี้ไม่ได้มาจากเล่ม วสท. โดยตรง แต่เป็นความผิดพลาดที่เงียบที่สุด
           แบบหนึ่ง เลือกแบตแรงดันต่ำ 48 V ไปคู่กับอินเวอร์เตอร์แรงดันสูง 100-700 V
           โปรแกรมก็คำนวณพลังงานและคืนทุนจนจบ ออกใบเสนอราคาได้ตามปกติ
           กว่าจะรู้ก็ตอนของถึงหน้างาน

           ตรรกะทั้งหมดอยู่ใน asc-batmatch.js ชุดเดียวกับที่ตัวเลือกอุปกรณ์ใช้
           จะได้ไม่มีสองมาตรฐานที่เพี้ยนออกจากกัน ถ้าโมดูลไม่ถูกโหลด คืน null เงียบ ๆ */
        id: 'bat-inverter',
        run(d) {
            const BM = global.AscBatMatch;
            if (!BM) return null;

            const bat = d.bat || {};
            const inv = d.inv1 || {};
            if (!batPicked(bat)) return null;                     // ไม่มีแบตเตอรี่ ไม่ต้องตรวจ
            if (!(inv.Model_Name || inv.model)) return null;

            /* เลือกรุ่นไว้แต่จำนวนเป็น 0 = ยังไม่ได้อยู่ในระบบที่จะสั่งของจริง
               ตารางวัสดุอุปกรณ์จึงไม่มีแถวแบตเตอรี่ ถ้าตรงนี้ยังฟ้องเรื่องความเข้ากันได้
               ผู้ใช้จะเจอสองแผงพูดคนละอย่างโดยไม่รู้ว่าอันไหนจริง
               จึงบอกความไม่ตรงกันตรง ๆ แทน แล้วค่อยไปตรวจความเข้ากันได้เมื่อมีจำนวนจริง */
            if (batQtyOf(bat) === 0) return { level: 'warn',
                title: 'เลือกรุ่นแบตเตอรี่ไว้ แต่จำนวนเป็น 0',
                detail: 'ระบบถือว่ายังไม่มีแบตเตอรี่อยู่ในแบบ ตารางวัสดุอุปกรณ์และใบเสนอราคาจึงไม่มีแบตเตอรี่ ' +
                        'ถ้าตั้งใจจะใส่แบตเตอรี่จริง ให้กรอกจำนวนก่อน แล้วระบบจะตรวจความเข้ากันได้กับอินเวอร์เตอร์ให้',
                evidence: ((bat.Manufacturer ? bat.Manufacturer + ' ' : '') + (bat.Model_Name || bat.model)) + ' · จำนวน 0',
                fix: ['กรอกจำนวนแบตเตอรี่ในช่องจำนวน ถ้าต้องการใช้แบตเตอรี่จริง',
                      'หรือล้างรุ่นแบตเตอรี่ออก ถ้างานนี้ไม่ใช้แบตเตอรี่'],
                kb: 'eit-batmatch' };

            const r = BM.match(inv, bat);
            const iName = (inv.Manufacturer ? inv.Manufacturer + ' ' : '') + (inv.Model_Name || inv.model);
            const bName = (bat.Manufacturer ? bat.Manufacturer + ' ' : '') + (bat.Model_Name || bat.model);
            const ev = bName + ' + ' + iName + ' · ' + (BM.LABEL[r.level] || r.level);

            if (r.level === 'no') return { level: 'error',
                title: 'แบตเตอรี่กับอินเวอร์เตอร์ต่อกันไม่ได้',
                detail: r.why + ' ถ้าสั่งของตามนี้ จะต่อใช้งานไม่ได้จริงที่หน้างาน ' +
                        'แต่ตัวเลขในรายงานจะคำนวณออกมาเหมือนใช้ได้ทุกอย่าง',
                evidence: ev,
                fix: ['เปลี่ยนแบตเตอรี่เป็นชนิดแรงดันเดียวกับที่อินเวอร์เตอร์รองรับ',
                      'หรือเปลี่ยนอินเวอร์เตอร์เป็นรุ่นที่รับแบตเตอรี่ชุดนี้ได้',
                      'ดูกลุ่ม ตรงตามเอกสาร ในตัวเลือกแบตเตอรี่ที่หน้าออกแบบ'],
                kb: 'battery-match' };

            if (r.level === 'partial') {
                const m = r.modules;
                const fixes = [];
                if (m && m.max >= m.min) {
                    fixes.push('เลือกรุ่นที่มี ' + m.min + '-' + m.max + ' โมดูล ' +
                               'หรือถอดโมดูลออกให้เหลือไม่เกิน ' + m.max + ' โมดูล แล้วเขียนจำนวนที่ใช้จริงไว้ในแบบ');
                    fixes.push('ความจุที่ได้จริงจะลดลงตามจำนวนโมดูลที่เหลือ ต้องคิดใหม่ก่อนเสนอราคา');
                } else {
                    fixes.push('ระบุจำนวนโมดูลที่ทำให้แรงดันอยู่ในช่วงของอินเวอร์เตอร์ แล้วเขียนไว้ในแบบ');
                }
                return { level: 'warn',
                    title: 'แบตเตอรี่เข้ากับอินเวอร์เตอร์ได้ไม่เต็มชุด',
                    detail: r.why + ' ต้องระบุจำนวนโมดูลที่ใช้จริงให้ชัดในแบบ ' +
                            'ไม่ใช่สั่งตามความจุรวมของตู้เต็ม',
                    evidence: ev + (m ? ' · ใช้ได้ ' + m.min + '-' + m.max + ' โมดูล จากที่ตู้มี ' + m.have : ''),
                    fix: fixes, kb: 'battery-match' };
            }

            if (r.level === 'doc') return { level: 'ok',
                title: 'แบตเตอรี่กับอินเวอร์เตอร์ตรงตามเอกสารผู้ผลิต',
                detail: r.why + (r.option ? ' · หน้างานต้องตั้ง Battery Option เป็น ' + r.option : ''),
                evidence: ev, kb: 'battery-match' };

            if (r.level === 'volt') return { level: 'info',
                title: 'แบตเตอรี่แรงดันเข้ากันได้ แต่เอกสารไม่ได้ยืนยัน',
                detail: r.why + ' ดาต้าชีตของทั้งสองฝั่งไม่ได้ระบุอีกฝั่งไว้ ' +
                        'จึงยันยืนไม่ได้ว่า BMS คุยกันรู้เรื่อง ต้องเช็คกับผู้ผลิตก่อนสั่งของ',
                evidence: ev,
                fix: ['ขอ compatibility list ฉบับล่าสุดจากผู้ผลิตอินเวอร์เตอร์ แล้วเติมลงดาต้าชีตในคลัง'],
                kb: 'battery-match' };

            return { level: 'info',
                title: 'ตรวจการจับคู่แบตเตอรี่กับอินเวอร์เตอร์ไม่ได้',
                detail: r.why + ' จึงยังฟันธงไม่ได้ว่าคู่นี้ใช้ด้วยกันได้หรือไม่',
                evidence: ev,
                fix: ['เติมช่วงแรงดันแบตเตอรี่ในดาต้าชีตของอุปกรณ์ทั้งสองตัว'],
                kb: 'battery-match' };
        }
    },

    {
        /* กำลังชาร์จและคายประจุที่ระบบทำได้จริง

           ข้อนี้ไม่ใช่ความปลอดภัย แต่เป็นตัวเลขที่ไปโผล่ในข้อเสนอที่ลูกค้าเซ็น
           อินเวอร์เตอร์ MG10RL พิกัดไฟสำรอง 10 kW แต่แบต MGL060 หนึ่งก้อน
           จ่ายต่อเนื่องได้ 3.07 kW ไฟสำรองจริงคือ 3.07 kW ไม่ใช่ 10 kW
           BMS จะจำกัดให้เอง โปรแกรมไม่ได้ผิดอะไร แต่ตัวเลขในใบเสนอราคาจะเกินจริง

           เตือนเฉพาะตอนที่แบตจ่ายไม่ถึง **พิกัดไฟสำรอง** ของอินเวอร์เตอร์
           เพราะนั่นคือเลขที่เขียนลงเอกสาร ส่วนการที่แบตเล็กกว่าพิกัดชาร์จสูงสุด
           เป็นเรื่องปกติและตั้งใจ จึงเป็นแค่ข้อสังเกต ไม่ใช่คำเตือน */
        id: 'bat-power',
        run(d) {
            const BM = global.AscBatMatch;
            if (!BM || !BM.powerFit) return null;

            const bat = d.bat || {}, inv = d.inv1 || {};
            if (!batPicked(bat)) return null;
            if (!(inv.Model_Name || inv.model)) return null;
            if (batQtyOf(bat) === 0) return null;   // ระบุจำนวนมาว่า 0 = ยังไม่อยู่ในแบบ กฎ bat-inverter บอกไปแล้ว

            const r = BM.powerFit(inv, bat, { batQty: bat.qty, invQty: inv.qty });
            if (!r) return null;

            const kw = BM.fmtKw;
            const bq = r.batQty > 1 ? ' (' + r.batQty + ' ชุด)' : '';
            const parts = [];
            if (r.batDis) parts.push('แบตคายประจุได้ ' + kw(r.batDis) + ' kW' + bq);
            if (r.invDis) parts.push('อินเวอร์เตอร์รับได้ ' + kw(r.invDis) + ' kW');
            if (r.backup) parts.push('พิกัดไฟสำรอง ' + kw(r.backup) + ' kW');
            const ev = parts.join(' · ') + (r.derived ? ' · กำลังของแบตคำนวณจากกระแสคูณแรงดันระบุ' : '');

            if (r.backupShort) return { level: 'warn',
                title: 'แบตเตอรี่จ่ายไฟไม่ถึงพิกัดไฟสำรองของอินเวอร์เตอร์',
                detail: 'อินเวอร์เตอร์พิกัดไฟสำรอง ' + kw(r.backup) + ' kW แต่แบตเตอรี่ชุดนี้' +
                        'คายประจุต่อเนื่องได้ ' + kw(r.batDis) + ' kW ' +
                        'ไฟสำรองที่ใช้ได้จริงคือ ' + kw(r.batDis) + ' kW ไม่ใช่ ' + kw(r.backup) + ' kW ' +
                        'BMS จะจำกัดให้เอง ระบบไม่พัง แต่ตัวเลขในข้อเสนอจะเกินจริงถ้าเขียนตามพิกัดอินเวอร์เตอร์',
                evidence: ev,
                fix: ['เพิ่มจำนวนชุดแบตเตอรี่ให้กำลังคายประจุรวมถึง ' + kw(r.backup) + ' kW',
                      'หรือเขียนกำลังไฟสำรองในข้อเสนอเป็น ' + kw(r.batDis) + ' kW ตามที่ทำได้จริง',
                      'ถ้าโหลดสำรองไม่ได้ต้องการเต็มพิกัดอยู่แล้ว ให้ระบุโหลดที่จะสำรองไว้ในแบบ'],
                kb: 'battery-match' };

            if (r.disLimitedByBattery || r.chgLimitedByBattery) return { level: 'info',
                title: 'กำลังชาร์จและคายประจุถูกจำกัดที่แบตเตอรี่ ไม่ใช่ที่อินเวอร์เตอร์',
                detail: 'คายประจุได้จริง ' + kw(r.disLimit) + ' kW และชาร์จได้จริง ' + kw(r.chgLimit) + ' kW ' +
                        'เป็นเรื่องปกติที่แบตเล็กกว่าพิกัดอินเวอร์เตอร์ แต่ต้องใช้ตัวเลขนี้ตอนคิดเวลาสำรองไฟ ' +
                        'ไม่ใช่พิกัดของอินเวอร์เตอร์',
                evidence: ev, kb: 'battery-match' };

            return { level: 'ok',
                title: 'แบตเตอรี่จ่ายไฟได้เต็มพิกัดของอินเวอร์เตอร์',
                detail: 'คายประจุได้จริง ' + kw(r.disLimit) + ' kW ชาร์จได้จริง ' + kw(r.chgLimit) + ' kW',
                evidence: ev, kb: 'battery-match' };
        }
    }

    ];

    /* ── เรียกใช้กฎทั้งหมด ─────────────────────────────────────────────── */
    function analyze(input) {
        const d = normalize(input);
        const out = [];
        RULES.forEach(rule => {
            let f = null;
            try { f = rule.run(d); }
            catch (e) {
                f = { level: 'info', title: 'ตรวจข้อ ' + rule.id + ' ไม่สำเร็จ',
                      detail: 'ข้อมูลไม่อยู่ในรูปที่คาดไว้ จึงข้ามการตรวจข้อนี้', evidence: String(e.message || e) };
            }
            if (f) out.push(Object.assign({ id: rule.id }, f));
        });
        const rank = { error: 0, warn: 1, info: 2, ok: 3 };
        out.sort((a, b) => rank[a.level] - rank[b.level]);
        return {
            findings: out,
            summary: {
                error: out.filter(f => f.level === 'error').length,
                warn:  out.filter(f => f.level === 'warn').length,
                info:  out.filter(f => f.level === 'info').length,
                ok:    out.filter(f => f.level === 'ok').length,
                checked: out.length,
                total: RULES.length
            },
            project: d.projectName
        };
    }

    /* ── วาดผลตรวจเป็น HTML ─────────────────────────────────────────────
       อยู่ในโมดูลนี้เพื่อให้หน้าออกแบบและหน้ารายงานใช้ตัวเดียวกัน
       ถ้าแยกกันเขียนสองที่ หน้าตาและถ้อยคำจะค่อยๆ เพี้ยนออกจากกันจนสับสน */
    const STYLE = {
        error: { bg: '#fef2f2', bd: '#fca5a5', fg: '#991b1b', mark: '🔴', label: 'ต้องแก้' },
        warn:  { bg: '#fffbeb', bd: '#fcd34d', fg: '#92400e', mark: '🟡', label: 'ควรตรวจสอบ' },
        info:  { bg: '#eff6ff', bd: '#93c5fd', fg: '#1e40af', mark: '🔵', label: 'ข้อสังเกต' },
        ok:    { bg: '#f0fdf4', bd: '#86efac', fg: '#166534', mark: '🟢', label: 'ผ่าน' }
    };

    const esc = s => String(s === undefined || s === null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    function renderHTML(findings, opts) {
        const o = opts || {};
        const show = o.levels || { error: true, warn: true, info: true, ok: false };
        const list = (findings || []).filter(f => show[f.level]);
        if (!list.length) return '<div style="color:#94a3b8;font-size:0.86em;padding:8px;">ไม่มีรายการตามตัวกรองที่เลือก</div>';
        return list.map(f => {
            const st = STYLE[f.level] || STYLE.info;
            const fixes = (f.fix || []).map(x => '<li>' + esc(x) + '</li>').join('');
            const kb = (f.kb && global.AscKB && AscKB.get(f.kb))
                ? '<div style="margin-top:5px;"><button type="button" onclick="AscKB.open(\'' + f.kb + '\')" ' +
                  'style="background:none;border:0;padding:0;cursor:pointer;text-decoration:underline;font-weight:600;font-size:0.8em;color:' +
                  st.fg + ';">อ่าน: ' + esc(AscKB.get(f.kb).title) + '</button></div>' : '';
            return '<div style="background:' + st.bg + ';border:1px solid ' + st.bd + ';border-radius:6px;padding:8px 10px;margin-bottom:7px;">' +
                '<div style="color:' + st.fg + ';font-weight:700;font-size:0.88em;line-height:1.4;">' +
                    st.mark + ' [' + st.label + '] ' + esc(f.title) + '</div>' +
                (f.detail ? '<div style="color:#334155;font-size:0.83em;line-height:1.55;margin-top:3px;">' + esc(f.detail) + '</div>' : '') +
                (f.evidence ? '<div style="color:#64748b;font-size:0.76em;font-family:monospace;margin-top:3px;word-break:break-word;">' + esc(f.evidence) + '</div>' : '') +
                ((f.eit || f.eitStd) ? '<div style="color:#94a3b8;font-size:0.73em;margin-top:3px;">อ้างอิง ' +
                    esc(f.eitStd || eitStd()) + (f.eit ? ' ข้อ ' + esc(f.eit) : '') + '</div>' : '') +
                (fixes ? '<ul style="list-style:disc;padding-left:18px;margin-top:5px;color:#334155;font-size:0.8em;line-height:1.5;">' + fixes + '</ul>' : '') +
                kb +
            '</div>';
        }).join('');
    }

    function summaryHTML(s) {
        if (!s) return '';
        return 'ตรวจ ' + s.checked + ' จาก ' + s.total + ' ข้อ · ' +
            '<b style="color:#991b1b">ต้องแก้ ' + s.error + '</b> · ' +
            '<b style="color:#92400e">ควรตรวจ ' + s.warn + '</b> · ' +
            '<b style="color:#1e40af">ข้อสังเกต ' + s.info + '</b> · ' +
            '<b style="color:#166534">ผ่าน ' + s.ok + '</b>';
    }

    global.AscAdvisor = { analyze, renderHTML, summaryHTML, _rules: RULES, _normalize: normalize,
                          _style: STYLE, _eitStd: eitStd, _eitClause: eitClause };

})(window);
