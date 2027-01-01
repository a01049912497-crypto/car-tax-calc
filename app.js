/*
 * 2027 자동차세·취등록세 감가 계산기
 * 땅끝 청년어부 생존 노트 — https://blog.naver.com/vinza99
 *
 * 외부 라이브러리 없음. 파일 하나로 GitHub Pages에 올리면 그대로 동작합니다.
 * 기준 확인일: 2027-01-01 (아래 STANDARDS 상수만 고치면 다음 해 기준으로 갱신됩니다)
 */
(function (global) {
  'use strict';

  /* =====================================================================
   * 1. 기준 상수 (2027-01-01 확인)
   * ===================================================================== */
  var STANDARDS = {
    verifiedAt: '2027-01-01',
    taxYear: 2027,
    blogUrl: 'https://blog.naver.com/vinza99',
    sisterUrl: 'https://a01049912497-crypto.github.io/benefit-calc-2027/',

    tax: {
      // 지방세법 제127조 제1항 제1호 — 비영업용 승용자동차 cc당 연세액
      brackets: [
        { maxCc: 1000, ratePerCc: 80 },
        { maxCc: 1600, ratePerCc: 140 },
        { maxCc: null, ratePerCc: 200 }
      ],
      // 지방세법 제127조 제1항 제3호 — 그 밖의 승용자동차(전기·태양열·알코올) 비영업용
      evFixed: 100000,
      // 지방세법 제151조 제1항 제7호 — 비영업용 승용 자동차세의 30%
      eduTaxRate: 0.30,
      // 지방세법 제127조 제1항 제2호 — 차령 3년 이상, 매년 5%p, 12년 초과는 12년으로 봄
      ageStart: 3,
      ageStep: 0.05,
      ageCapYear: 12,
      // 지방세법 제128조 제4항 — 연세액 10만 원 이하
      smallAnnualLimit: 100000,
      // 지방세법 제128조 제3항·시행령 제125조 제6항 (2027년 과세분, 평년 365일 기준)
      prepay: {
        interestRate: 0.05,
        annualCapRate: 0.10,
        periods: {
          jan: { label: '1월', range: '1월 16일~31일(2027년은 2월 1일까지)', kind: 'annual', days: 334, daysOf: 365 },
          mar: { label: '3월', range: '3월 16일~31일', kind: 'annual', days: 275, daysOf: 365 },
          jun: { label: '6월', range: '6월 16일~30일', kind: 'second', rate: 0.05 },
          sep: { label: '9월', range: '9월 16일~30일', kind: 'second', days: 92, daysOf: 184 }
        }
      }
    },

    acquisition: {
      // 지방세법 제12조 제1항 제2호
      carTypes: {
        passenger: { label: '비영업용 승용차', short: '승용', rate: 0.07, note: '가솔린·디젤·하이브리드 승용 (감면 없음)' },
        compact: { label: '경차(경형 승용차)', short: '경차', rate: 0.04, note: '세율 4% + 산출세액 75만 원까지 감면' },
        vanTruck: { label: '비영업용 승합·화물차', short: '승합·화물', rate: 0.05, note: '11인승 이상 승합, 화물, 특수차 등' },
        business: { label: '영업용 자동차', short: '영업용', rate: 0.04, note: '택시·버스·렌터카·영업용 화물 등' }
      },
      powers: {
        ice: { label: '가솔린·디젤·하이브리드', short: '내연·하이브리드' },
        electric: { label: '전기차', short: '전기차' },
        hydrogen: { label: '수소전기차', short: '수소전기차' }
      },
      // 지방세특례제한법 제67조 제1항 — 경형 승용차 75만 원 (2027-12-31까지)
      compactLimit: 750000,
      compactUntil: '2027-12-31',
      // 지방세특례제한법 제66조 제5항 — 수소전기차 140만 원 (2027-12-31까지)
      hydrogenLimit: 1400000,
      hydrogenUntil: '2027-12-31',
      // 지방세특례제한법 제66조 제4항 — 전기자동차
      electric: {
        y2026: { limit: 1400000, label: '2026년 취득 · 140만 원' },
        y2027Amended: { limit: 900000, label: '2027년 · 90만 원' },
        y2027Sunset: { limit: 0, label: '2030년~ · 0원' }
      },
      // 지방세법 제17조 — 과세표준 50만 원 이하 면세
      smallExempt: 500000,
      // 지방세법 제20조 — 취득일부터 60일 이내 신고납부
      filingDays: 60,
      vatDivisor: 1.1
    }
  };

  /* =====================================================================
   * 2. 공용 도우미
   * ===================================================================== */
  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function floorWon(n) {
    return Math.floor(n + 1e-9);
  }

  // 지방세 세액은 10원 미만 절사
  function floor10(n) {
    return Math.floor((n + 1e-9) / 10) * 10;
  }

  function toNumber(v, fallback) {
    var n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  /* =====================================================================
   * 3. 자동차세 (지방세법 제127조·제128조·제151조)
   * ===================================================================== */
  function ccRate(cc) {
    var br = STANDARDS.tax.brackets;
    for (var i = 0; i < br.length; i++) {
      if (br[i].maxCc === null || cc <= br[i].maxCc) return br[i].ratePerCc;
    }
    return br[br.length - 1].ratePerCc;
  }

  /** 지방세법 시행령 제122조 제2항 — 과세연도·기분별 차령 */
  function taxAge(baseYear, baseMonth, taxYear, half) {
    var n;
    if (baseMonth <= 6) {
      n = taxYear - baseYear + 1;
    } else {
      n = taxYear - baseYear + (half === 2 ? 1 : 0);
    }
    return Math.max(0, n);
  }

  /** 차령별 경감률: 3년 5% → 12년 50% (그 이후 고정) */
  function ageReductionPct(age) {
    if (!(age >= STANDARDS.tax.ageStart)) return 0;
    var capped = Math.min(age, STANDARDS.tax.ageCapYear);
    return Math.round((capped - 2) * STANDARDS.tax.ageStep * 100) / 100;
  }

  function halfYearTax(baseAmount, pct) {
    var half = baseAmount / 2;
    return floor10(half - half * pct);
  }

  /** 연납·일괄고지 공제액 (원 단위 절사). sep가 연세액 10만 원 이하 차에는 없음 → null */
  function prepayDeduction(key, annualTax, secondHalfTax, small) {
    var p = STANDARDS.tax.prepay;
    var r = p.interestRate;
    if (key === 'none') {
      return small ? floorWon(secondHalfTax * r) : 0;
    }
    if (key === 'jan') return floorWon(annualTax * (334 / 365) * r);
    if (key === 'mar') return floorWon(annualTax * (275 / 365) * r);
    if (key === 'jun') return floorWon(secondHalfTax * r);
    if (key === 'sep') {
      if (small) return null;
      return floorWon(secondHalfTax * (92 / 184) * r);
    }
    return 0;
  }

  function prepayPct(key, small) {
    if (key === 'jan') return 334 / 365 * 0.05 * 100;
    if (key === 'mar') return 275 / 365 * 0.05 * 100;
    if (key === 'jun') return 2.5;
    if (key === 'sep') return small ? null : 1.25;
    return small ? 2.5 : 0;
  }

  /** 연도별 자동차세 예상표 */
  function buildTaxSchedule(isEv, baseAmount, regYear, regMonth, taxYear) {
    var rows = [];
    var eduRate = STANDARDS.tax.eduTaxRate;
    if (isEv) {
      var t1 = halfYearTax(baseAmount, 0);
      var t2 = floor10(baseAmount - t1);
      var tax = t1 + t2;
      var edu = floor10(t1 * eduRate) + floor10(t2 * eduRate);
      rows.push({
        year: taxYear, age1: null, age2: null, ageText: '경감 없음', pct1: 0, pct2: 0, pctText: '0%',
        tax: tax, edu: edu, total: tax + edu, capped: false, flat: true
      });
      return rows;
    }
    var guard = 0;
    for (var y = taxYear; y <= taxYear + 20 && guard < 25; y++, guard++) {
      var n1 = taxAge(regYear, regMonth, y, 1);
      var n2 = taxAge(regYear, regMonth, y, 2);
      var p1 = ageReductionPct(n1);
      var p2 = ageReductionPct(n2);
      var a1 = halfYearTax(baseAmount, p1);
      var a2 = halfYearTax(baseAmount, p2);
      var taxY = a1 + a2;
      var eduY = floor10(a1 * eduRate) + floor10(a2 * eduRate);
      var capped = n1 >= 12 && n2 >= 12;
      rows.push({
        year: y,
        age1: n1, age2: n2,
        ageText: n1 === n2 ? (n1 + '년') : (n1 + '·' + n2 + '년'),
        pct1: p1, pct2: p2,
        pctText: p1 === p2 ? (Math.round(p1 * 100) + '%') : (Math.round(p1 * 100) + '~' + Math.round(p2 * 100) + '%'),
        tax: taxY, edu: eduY, total: taxY + eduY,
        capped: capped, flat: false
      });
      if (capped) break;
    }
    return rows;
  }

  /** 비영업용 승용차 자동차세 (2027년 과세분) */
  function computeCarTax(opts) {
    var o = opts || {};
    var t = STANDARDS.tax;
    var taxYear = STANDARDS.taxYear;
    var isEv = !!o.isEv;
    var cc = clamp(Math.round(toNumber(o.cc, 2000)), 0, 10000);
    var regYear = clamp(Math.round(toNumber(o.regYear, 2022)), 1900, taxYear);
    var regMonth = clamp(Math.round(toNumber(o.regMonth, 3)), 1, 12);
    var prepayKeys = ['none', 'jan', 'mar', 'jun', 'sep'];
    var prepay = prepayKeys.indexOf(o.prepay) >= 0 ? o.prepay : 'none';

    var ratePerCc = isEv ? 0 : ccRate(cc);
    var baseAmount = isEv ? t.evFixed : cc * ratePerCc;

    var age1 = null, age2 = null, pct1 = 0, pct2 = 0;
    if (!isEv) {
      age1 = taxAge(regYear, regMonth, taxYear, 1);
      age2 = taxAge(regYear, regMonth, taxYear, 2);
      pct1 = ageReductionPct(age1);
      pct2 = ageReductionPct(age2);
    }

    var term1Tax = halfYearTax(baseAmount, pct1);
    var term2Tax = isEv ? floor10(baseAmount - term1Tax) : halfYearTax(baseAmount, pct2);
    var annualTax = term1Tax + term2Tax;
    var eduTerm1 = floor10(term1Tax * t.eduTaxRate);
    var eduTerm2 = floor10(term2Tax * t.eduTaxRate);
    var annualEdu = eduTerm1 + eduTerm2;
    var annualTotal = annualTax + annualEdu;

    var small = annualTax <= t.smallAnnualLimit;

    // 연납 시기별 옵션
    var prepayOptions = [];
    var activeOption = null;
    prepayKeys.forEach(function (key) {
      var d = prepayDeduction(key, annualTax, term2Tax, small);
      var available = d !== null;
      var ded = available ? d : floorWon(term2Tax * t.prepay.interestRate);
      var taxAfter = floor10(annualTax - ded);
      var eduAfter = floor10(taxAfter * t.eduTaxRate);
      var opt = {
        key: key,
        label: key === 'none' ? '연납 안 함 (6월·12월 분납)' : (t.prepay.periods[key].label + ' 연납'),
        range: key === 'none' ? '1기분 6월 · 2기분 12월' : t.prepay.periods[key].range,
        smallBilling: small && (key === 'none' || key === 'jun' || key === 'sep'),
        deduction: ded,
        pct: prepayPct(key, small),
        available: available,
        taxAfter: taxAfter,
        eduAfter: eduAfter,
        total: taxAfter + eduAfter,
        active: key === prepay
      };
      prepayOptions.push(opt);
      if (key === prepay) activeOption = opt;
    });

    var deduction = activeOption.deduction;
    var taxAfter = activeOption.taxAfter;
    var eduAfter = activeOption.eduAfter;
    var totalAfter = activeOption.total;
    var sepUnavailable = prepay === 'sep' && small;

    // 올해 기준 분납 표시
    var term1Amount, term2Amount, term1Detail, term2Detail;
    if (small) {
      if (prepay === 'jan' || prepay === 'mar') {
        term1Amount = totalAfter;
        term1Detail = t.prepay.periods[prepay].label + ' 연납 · 자동차세 ' + fmtWon(taxAfter) + ' + 지방교육세 ' + fmtWon(eduAfter);
        term2Amount = 0;
        term2Detail = '연납으로 납부 완료 · 추가 부과 없음';
      } else {
        term1Amount = totalAfter;
        term1Detail = '6월 일괄 고지 · 자동차세 ' + fmtWon(taxAfter) + ' + 지방교육세 ' + fmtWon(eduAfter);
        term2Amount = 0;
        term2Detail = '연세액 10만 원 이하라 6월에 1년분을 함께 고지해요';
      }
    } else if (prepay === 'jan' || prepay === 'mar') {
      term1Amount = totalAfter;
      term1Detail = t.prepay.periods[prepay].label + ' 연납(한 번에) · 자동차세 ' + fmtWon(taxAfter) + ' + 지방교육세 ' + fmtWon(eduAfter);
      term2Amount = 0;
      term2Detail = '연납으로 납부 완료 · 추가 부과 없음';
    } else if (prepay === 'jun' || prepay === 'sep') {
      var secondTaxAfter = floor10(term2Tax - deduction);
      var secondEduAfter = floor10(secondTaxAfter * t.eduTaxRate);
      term1Amount = term1Tax + eduTerm1;
      term1Detail = '자동차세 ' + fmtWon(term1Tax) + ' + 지방교육세 ' + fmtWon(eduTerm1);
      term2Amount = secondTaxAfter + secondEduAfter;
      term2Detail = t.prepay.periods[prepay].label + ' 연납으로 2기분 선납 · 자동차세 ' + fmtWon(secondTaxAfter) + ' + 지방교육세 ' + fmtWon(secondEduAfter);
      taxAfter = term1Tax + secondTaxAfter;
      eduAfter = eduTerm1 + secondEduAfter;
      totalAfter = term1Amount + term2Amount;
    } else {
      term1Amount = term1Tax + eduTerm1;
      term1Detail = '자동차세 ' + fmtWon(term1Tax) + ' + 지방교육세 ' + fmtWon(eduTerm1);
      term2Amount = term2Tax + eduTerm2;
      term2Detail = '자동차세 ' + fmtWon(term2Tax) + ' + 지방교육세 ' + fmtWon(eduTerm2);
    }

    var schedule = buildTaxSchedule(isEv, baseAmount, regYear, regMonth, taxYear);

    var ageText;
    if (isEv) ageText = '전기차 (차령 경감 없음)';
    else if (age1 === age2) ageText = '차령 ' + age2 + '년';
    else ageText = '차령 ' + age1 + '년(상반기)·' + age2 + '년(하반기)';

    var reductionLabel;
    if (isEv) reductionLabel = '정액 10만 원';
    else if (pct2 === 0) reductionLabel = '차령 경감 없음';
    else if (pct1 === pct2) reductionLabel = '차령 ' + age2 + '년 · ' + Math.round(pct1 * 100) + '% 경감';
    else reductionLabel = '차령 ' + age1 + '·' + age2 + '년 · ' + Math.round(pct1 * 100) + '~' + Math.round(pct2 * 100) + '% 경감';

    return {
      isEv: isEv,
      cc: cc,
      taxYear: taxYear,
      ratePerCc: ratePerCc,
      baseAmount: baseAmount,
      regYear: regYear,
      regMonth: regMonth,
      age1: age1,
      age2: age2,
      ageText: ageText,
      pct1: pct1,
      pct2: pct2,
      reductionLabel: reductionLabel,
      reductionAmount: baseAmount - annualTax,
      term1Tax: term1Tax,
      term2Tax: term2Tax,
      eduTerm1: eduTerm1,
      eduTerm2: eduTerm2,
      annualTax: annualTax,
      annualEdu: annualEdu,
      annualTotal: annualTotal,
      small: small,
      prepay: prepay,
      sepUnavailable: sepUnavailable,
      deduction: deduction,
      taxAfter: taxAfter,
      eduAfter: eduAfter,
      totalAfter: totalAfter,
      prepayOptions: prepayOptions,
      term1Amount: term1Amount,
      term2Amount: term2Amount,
      term1Detail: term1Detail,
      term2Detail: term2Detail,
      schedule: schedule
    };
  }

  /* =====================================================================
   * 4. 취득세 (지방세법 제12조·지방세특례제한법 제66조·제67조·제180조)
   * ===================================================================== */
  function computeAcquisition(opts) {
    var o = opts || {};
    var a = STANDARDS.acquisition;
    var price = clamp(Math.round(toNumber(o.price, 0)), 0, 10000000000);
    var carType = a.carTypes[o.carType] ? o.carType : 'passenger';
    var power = a.powers[o.power] ? o.power : 'ice';
    var purchase = o.purchase === 'used' ? 'used' : 'new';
    var vatIncluded = o.vatIncluded === undefined ? (purchase === 'new') : !!o.vatIncluded;
    var electricKey = a.electric[o.electricKey] ? o.electricKey : 'y2027Amended';

    var type = a.carTypes[carType];
    var vat = vatIncluded ? floorWon(price / 11) : 0;
    var base = price - vat;
    var computed = floor10(base * type.rate);

    // 감면 후보 (제180조 중복 특례 배제 → 큰 것 하나만)
    var reductions = [];
    if (carType === 'compact') {
      var cAmount = computed <= a.compactLimit ? computed : a.compactLimit;
      reductions.push({
        key: 'compact',
        label: '경차 감면',
        amount: cAmount,
        detail: computed <= a.compactLimit
          ? '산출세액 75만 원 이하 → 면제 (지방세특례제한법 제67조)'
          : '경차 감면 75만 원 공제 (2027-12-31까지)'
      });
    }
    if (power === 'electric') {
      var eLimit = a.electric[electricKey].limit;
      reductions.push({
        key: 'electric',
        label: '전기차 감면',
        amount: Math.min(computed, eLimit),
        detail: eLimit > 0
          ? '전기차 취득세 감면 한도 ' + fmtWon(eLimit) + ' (지방세특례제한법 제66조 제4항)'
          : '전기차 감면 0원 (2030년 1월 1일 취득분부터 감면 종료, 재입법 전)'
      });
    }
    if (power === 'hydrogen') {
      reductions.push({
        key: 'hydrogen',
        label: '수소전기차 감면',
        amount: Math.min(computed, a.hydrogenLimit),
        detail: '수소전기차 감면 한도 ' + fmtWon(a.hydrogenLimit) + ' (2027-12-31까지)'
      });
    }

    var best = null;
    reductions.forEach(function (r) {
      if (!best || r.amount > best.amount) best = r;
    });

    var smallExempt = base <= a.smallExempt;
    var reduction = 0;
    var reductionLabel = '해당 없음';
    var reductionDetail = '적용할 감면이 없어요';
    var reductionKind = 'none';
    if (smallExempt) {
      reduction = computed;
      reductionLabel = '50만 원 이하 면세';
      reductionDetail = '과세표준 50만 원 이하 → 취득세 면제 (지방세법 제17조)';
      reductionKind = 'small';
    } else if (best && best.amount > 0) {
      reduction = best.amount;
      reductionLabel = best.label;
      reductionDetail = best.detail;
      reductionKind = best.key;
    }
    reduction = Math.min(reduction, computed);
    var payable = Math.max(0, computed - reduction);

    // 전기차 기준별 비교
    var compare = [];
    if (power === 'electric' && !o._noCompare) {
      ['y2026', 'y2027Amended', 'y2027Sunset'].forEach(function (key) {
        var alt = computeAcquisition({
          price: price, carType: carType, power: power, purchase: purchase,
          vatIncluded: vatIncluded, electricKey: key, _noCompare: true
        });
        compare.push({
          key: key,
          label: a.electric[key].label,
          limit: a.electric[key].limit,
          reduction: alt.reduction,
          payable: alt.payable,
          active: key === electricKey
        });
      });
    }

    return {
      price: price,
      purchase: purchase,
      vatIncluded: vatIncluded,
      vat: vat,
      base: base,
      carType: carType,
      carTypeLabel: type.label,
      carTypeShort: type.short,
      rate: type.rate,
      power: power,
      powerLabel: a.powers[power].label,
      powerShort: a.powers[power].short,
      electricKey: electricKey,
      electricLimit: a.electric[electricKey].limit,
      computed: computed,
      reductions: reductions,
      reduction: reduction,
      reductionLabel: reductionLabel,
      reductionDetail: reductionDetail,
      reductionKind: reductionKind,
      payable: payable,
      smallExempt: smallExempt,
      compare: compare
    };
  }

  /* =====================================================================
   * 5. 표시용 도우미
   * ===================================================================== */
  function fmt(n) {
    var v = Math.round(Number(n) || 0);
    return v.toLocaleString('en-US');
  }

  function fmtWon(n) {
    return fmt(n) + '원';
  }

  function approxManwon(n) {
    return '약 ' + fmt(Math.round(n / 10000)) + '만 원';
  }

  function parseDigits(str) {
    var d = String(str == null ? '' : str).replace(/[^0-9]/g, '');
    return d ? parseInt(d, 10) : 0;
  }

  /* =====================================================================
   * 6. 복사·공유용 텍스트
   * ===================================================================== */
  function buildTaxText(r) {
    var lines = [
      '[2027 자동차세 계산 결과]',
      r.isEv
        ? '차종: 전기차 (그 밖의 승용자동차 · 정액 10만 원, 차령 경감 없음)'
        : ('차종: 비영업용 승용 ' + fmt(r.cc) + 'cc (' + r.ratePerCc + '원/cc) · ' + r.ageText),
      '배기량 기준 연세액: ' + fmtWon(r.baseAmount),
      '차령 경감: ' + r.reductionLabel + ' (−' + fmtWon(r.reductionAmount) + ')',
      '자동차세: ' + fmtWon(r.annualTax),
      '지방교육세(30%): ' + fmtWon(r.annualEdu),
      '연간 합계: ' + fmtWon(r.annualTotal)
    ];
    if (r.deduction > 0 || r.prepay !== 'none') {
      lines.push('연납(' + r.prepay + '): 공제 ' + fmtWon(r.deduction) + ' → 낼 세금 ' + fmtWon(r.totalAfter));
    }
    if (r.small) lines.push('※ 연세액 10만 원 이하라 6월에 1년분이 일괄 고지돼요.');
    lines.push('');
    lines.push('기준일 2027.01.01 · 2027년 과세분 · 참고용 모의 계산');
    lines.push('자세한 안내: ' + STANDARDS.blogUrl);
    return lines.join('\n');
  }

  function buildAcqText(r) {
    var lines = [
      '[2027 자동차 취득세 계산 결과]',
      '차량 가격: ' + fmtWon(r.price) + (r.vatIncluded ? ' (부가세 포함)' : ' (과세표준)'),
      '과세표준: ' + fmtWon(r.base),
      '차종: ' + r.carTypeLabel + ' · 세율 ' + Math.round(r.rate * 1000) / 10 + '%',
      '동력원: ' + r.powerLabel,
      '산출세액: ' + fmtWon(r.computed),
      '감면: ' + r.reductionLabel + ' −' + fmtWon(r.reduction),
      '낼 취득세: ' + fmtWon(r.payable),
      '지방교육세·농어촌특별세: 0원 (자동차 취득세는 과세 대상 아님)'
    ];
    if (r.power === 'electric') {
      lines.push('※ 전기차 감면: 2027년 90만 원·2028~2029년 70만 원 (2026년 12월 31일 의결·공포, 2027년 1월 1일 시행 확정, 감면 기한 2029년 12월 31일)');
    }
    lines.push('');
    lines.push('기준일 2027.01.01 · 참고용 모의 계산 · 지역개발채권·번호판 등 부대비용 미포함');
    lines.push('자세한 안내: ' + STANDARDS.blogUrl);
    return lines.join('\n');
  }

  /* =====================================================================
   * 7. 브라우저 UI (document가 있을 때만 실행)
   * ===================================================================== */
  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined' && module.exports) {
      module.exports = {
        STANDARDS: STANDARDS,
        computeCarTax: computeCarTax,
        computeAcquisition: computeAcquisition,
        ccRate: ccRate,
        taxAge: taxAge,
        ageReductionPct: ageReductionPct,
        prepayDeduction: prepayDeduction,
        buildTaxSchedule: buildTaxSchedule,
        fmt: fmt,
        fmtWon: fmtWon
      };
    }
    return;
  }

  var Core = {
    STANDARDS: STANDARDS,
    computeCarTax: computeCarTax,
    computeAcquisition: computeAcquisition,
    ccRate: ccRate,
    taxAge: taxAge,
    ageReductionPct: ageReductionPct,
    prepayDeduction: prepayDeduction,
    buildTaxSchedule: buildTaxSchedule,
    fmt: fmt,
    fmtWon: fmtWon,
    approxManwon: approxManwon
  };
  global.CarTaxCalc = Core;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var toastTimer = null;
  function showToast(msg) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('is-show'); }, 2200);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }).catch(function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }

  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function shareOrCopy(text) {
    if (navigator.share) {
      return navigator.share({ title: document.title, text: text }).then(function () {
        return 'shared';
      }).catch(function (err) {
        if (err && err.name === 'AbortError') return 'aborted';
        return copyText(text).then(function (ok) { return ok ? 'copied' : 'failed'; });
      });
    }
    return copyText(text).then(function (ok) { return ok ? 'copied' : 'failed'; });
  }

  function setRangeFill(el) {
    if (!el) return;
    var min = Number(el.min);
    var max = Number(el.max);
    var val = Number(el.value);
    var pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    el.style.setProperty('--fill', pct.toFixed(2) + '%');
  }

  /* ---------- 탭 ---------- */
  var TABS = ['tax', 'acquisition'];
  var activeTab = 'tax';
  var miniStore = {};

  function shouldShowMiniBar(s) {
    if (!s) return false;
    if (global.innerWidth >= 860) return false;
    var target = document.querySelector(s.target);
    if (!target) return false;
    var rect = target.getBoundingClientRect();
    var inView = rect.top < global.innerHeight - 120 && rect.bottom > 80;
    return !inView;
  }

  function syncMiniBar() {
    var bar = $('#minibar');
    if (!bar) return;
    var s = miniStore[activeTab];
    if (!s) { bar.classList.remove('is-show'); return; }
    $('#minibar-label').textContent = s.label;
    $('#minibar-total').textContent = s.total;
    bar.classList.toggle('is-show', shouldShowMiniBar(s));
  }

  function setMiniState(tab, label, total, target) {
    miniStore[tab] = { label: label, total: total, target: target };
    if (tab === activeTab) syncMiniBar();
  }

  function initMiniBar() {
    var bar = $('#minibar');
    var go = $('#minibar-go');
    if (!bar || !go) return;
    go.addEventListener('click', function () {
      var s = miniStore[activeTab];
      if (!s) return;
      var target = document.querySelector(s.target);
      if (target && target.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    var onScroll = function () { syncMiniBar(); };
    global.addEventListener('scroll', onScroll, { passive: true });
    global.addEventListener('resize', onScroll);
  }

  function initTabs() {
    var tabs = $all('[role="tab"]');
    var panels = $all('[role="tabpanel"]');

    function activate(name, updateHash) {
      if (TABS.indexOf(name) < 0) name = 'tax';
      tabs.forEach(function (t) {
        var on = t.getAttribute('data-tab') === name;
        t.classList.toggle('is-active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
        t.setAttribute('tabindex', on ? '0' : '-1');
      });
      panels.forEach(function (p) {
        var on = p.id === 'panel-' + name;
        p.classList.toggle('is-active', on);
        p.hidden = !on;
      });
      if (updateHash && global.history && history.replaceState) {
        history.replaceState(null, '', '#' + name);
      }
      activeTab = name;
      syncMiniBar();
    }

    tabs.forEach(function (t, idx) {
      t.addEventListener('click', function () { activate(t.getAttribute('data-tab'), true); });
      t.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        e.preventDefault();
        var next = (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        tabs[next].focus();
        activate(tabs[next].getAttribute('data-tab'), true);
      });
    });

    var initial = (global.location.hash || '').replace('#', '');
    activate(TABS.indexOf(initial) >= 0 ? initial : 'tax', false);

    global.addEventListener('hashchange', function () {
      var h = (global.location.hash || '').replace('#', '');
      if (TABS.indexOf(h) >= 0) activate(h, false);
    });
  }

  /* ---------- 자동차세 ---------- */
  function initTax() {
    var state = { isEv: false, cc: 2000, regYear: 2022, regMonth: 3, prepay: 'none' };
    var ccRange = $('#tax-cc');
    var ccNum = $('#tax-cc-num');
    var ccField = $('#tax-cc-field');
    var regField = $('#tax-reg-field');
    var regYearSel = $('#tax-reg-year');
    var regMonthSel = $('#tax-reg-month');
    var ageOut = $('#tax-age-out');
    var evButtons = $all('[data-tax-ev]');
    var prepayButtons = $all('[data-tax-prepay]');
    var chips = $all('[data-tax-cc]');
    var ccHintDefault = $('#tax-cc-hint') ? $('#tax-cc-hint').getAttribute('data-default') : '';
    var cmpWrap = $('#tax-prepay-compare');

    // 등록 연도 옵션 (2000~2027)
    for (var y = STANDARDS.taxYear; y >= 2000; y--) {
      var opt = document.createElement('option');
      opt.value = String(y);
      opt.textContent = y + '년';
      regYearSel.appendChild(opt);
    }
    for (var m = 1; m <= 12; m++) {
      var mo = document.createElement('option');
      mo.value = String(m);
      mo.textContent = m + '월';
      regMonthSel.appendChild(mo);
    }

    function render() {
      var r = computeCarTax(state);

      ccButtonsSync();
      ccField.hidden = state.isEv;
      regField.hidden = state.isEv;
      evButtons.forEach(function (b) { b.classList.toggle('is-active', (b.getAttribute('data-tax-ev') === '1') === state.isEv); });

      ccRange.value = String(r.cc);
      setRangeFill(ccRange);
      if (document.activeElement !== ccNum) ccNum.value = fmt(r.cc);
      regYearSel.value = String(state.regYear);
      regMonthSel.value = String(state.regMonth);
      chips.forEach(function (c) { c.classList.toggle('is-active', !state.isEv && Number(c.getAttribute('data-tax-cc')) === state.cc); });

      ageOut.textContent = r.ageText;
      prepayButtons.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-tax-prepay') === state.prepay); });

      // 결과 카드
      $('#tax-std').textContent = '2027년 과세분 · 지방세법 제127조·제128조·제151조 · 지방교육세 30% 포함';
      $('#tax-pill').textContent = r.reductionLabel;
      $('#tax-total').textContent = fmtWon(r.totalAfter);
      var sub = r.isEv
        ? (approxManwon(r.totalAfter) + ' · 전기차 정액 10만 원 + 지방교육세 30%')
        : (approxManwon(r.totalAfter) + ' · 자동차세 ' + fmtWon(r.taxAfter) + ' + 지방교육세 ' + fmtWon(r.eduAfter));
      if (r.deduction > 0 && !(r.small && r.prepay === 'none')) sub += ' · 연납 공제 −' + fmtWon(r.deduction);
      $('#tax-total-words').textContent = sub;

      $('#tax-base').textContent = fmtWon(r.baseAmount);
      $('#tax-base-detail').textContent = r.isEv
        ? '그 밖의 승용자동차(전기) · 비영업용 정액'
        : (fmt(r.cc) + 'cc × ' + r.ratePerCc + '원 (비영업용 승용)');
      $('#tax-reduce').textContent = fmtWon(r.annualTax);
      $('#tax-reduce-detail').textContent = r.isEv
        ? '차령 경감 없음 (전기차는 대상 아님)'
        : (r.reductionAmount > 0
          ? (r.ageText + ' · ' + r.reductionLabel.replace(/^.*· /, '') + ' (−' + fmtWon(r.reductionAmount) + ')')
          : (r.ageText + ' · 경감 없음 (−0원)'));
      $('#tax-edu').textContent = fmtWon(r.annualEdu);
      $('#tax-edu-detail').textContent = '자동차세의 30% (지방세법 제151조 제1항 제7호)';

      var deductRow = $('#tax-deduct-row');
      if (r.deduction > 0) {
        deductRow.hidden = false;
        $('#tax-deduct').textContent = '−' + fmtWon(r.deduction);
        var deductDetail;
        if (r.prepay === 'none') deductDetail = '연세액 10만 원 이하 · 제2기분 세액의 5% 공제';
        else if (r.prepay === 'jan') deductDetail = '1월 연납 · 연세액 × 334/365 × 5%';
        else if (r.prepay === 'mar') deductDetail = '3월 연납 · 연세액 × 275/365 × 5%';
        else if (r.prepay === 'jun') deductDetail = '6월 연납 · 제2기분 세액 × 5%';
        else deductDetail = '9월 연납 · 제2기분 세액 × 92/184 × 5%';
        $('#tax-deduct-detail').textContent = deductDetail;
      } else {
        deductRow.hidden = true;
      }

      $('#tax-term1').textContent = fmtWon(r.term1Amount);
      $('#tax-term1-detail').textContent = r.term1Detail;
      $('#tax-term1-title').textContent = r.small ? '1기분 (6월 일괄 고지)' : (r.prepay === 'jan' || r.prepay === 'mar' ? '연납 납부 (' + STANDARDS.tax.prepay.periods[r.prepay].label + ')' : '1기분 (6월 16~30일)');
      $('#tax-term2').textContent = r.term2Amount === 0 ? '0원' : fmtWon(r.term2Amount);
      $('#tax-term2-detail').textContent = r.term2Detail;
      $('#tax-term2-title').textContent = (r.small || r.prepay === 'jan' || r.prepay === 'mar') ? '2기분' : (r.prepay === 'jun' || r.prepay === 'sep' ? '2기분 (' + STANDARDS.tax.prepay.periods[r.prepay].label + ' 선납)' : '2기분 (12월 16~31일)');

      var summary = r.prepay === 'none'
        ? (r.small ? '6월 일괄 고지 기준' : '분납 기준 (자동차세 + 지방교육세)')
        : (STANDARDS.tax.prepay.periods[r.prepay].label + ' 연납 기준 (자동차세 + 지방교육세)');
      $('#tax-summary').textContent = summary;
      $('#tax-total2').textContent = fmtWon(r.totalAfter);

      // 판정 문구
      var v = '';
      if (r.isEv) {
        v = '전기차는 \'그 밖의 승용자동차\' 비영업용 정액 연 100,000원에 지방교육세 30%(30,000원)가 붙어요. 차령 경감 대상이 아니고, 연세액이 10만 원 이하라 6월에 1년분이 일괄 고지되며 제2기분 세액의 5%가 공제돼요.';
      } else {
        if (r.age2 < 3) {
          v = r.ageText + ' — 차령 3년부터 매년 5%씩 경감돼요. 아직 경감 전이에요.';
        } else {
          v = r.ageText + ' — ' + r.reductionLabel.replace(/^.*· /, '') + ' 적용돼요. 차령 12년부터는 50%가 최대예요.';
        }
        if (r.age1 !== r.age2) {
          v += ' 7~12월 등록 차는 상반기(차령 ' + r.age1 + '년)와 하반기(차령 ' + r.age2 + '년) 금액이 달라요.';
        }
        if (r.regYear === STANDARDS.taxYear) {
          v += ' 2027년에 새로 등록하는 차는 실제로는 등록일부터 일할 계산돼요.';
        }
        if (r.deduction > 0) {
          v += ' ' + (r.prepay === 'none' ? '6월 일괄 고지로 ' : STANDARDS.tax.prepay.periods[r.prepay].label + ' 연납으로 ') + fmtWon(r.deduction) + '을 아껴요.';
        }
      }
      if (r.sepUnavailable) {
        v += ' 연세액 10만 원 이하 차는 6월에 1년분이 고지돼서 9월 연납 대상이 아니에요.';
      }
      $('#tax-verdict').textContent = v;

      // 연납 시기별 비교 행
      if (cmpWrap) {
        cmpWrap.innerHTML = '';
        r.prepayOptions.forEach(function (o) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'cmp-row' + (o.active ? ' is-active' : '');
          btn.setAttribute('data-tax-prepay-cmp', o.key);
          btn.setAttribute('aria-pressed', o.active ? 'true' : 'false');
          var pctText = o.key === 'none'
            ? (r.small ? '6월 일괄' : '공제 없음')
            : (o.key === 'sep' && r.small ? '대상 없음' : ((Math.round(o.pct * 100) / 100) + '%'));
          var amountText = o.key === 'none' && r.small
            ? fmtWon(o.total) + ' (6월 일괄)'
            : (o.key === 'sep' && r.small ? '—' : fmtWon(o.total));
          btn.innerHTML = '';
          var name = document.createElement('span');
          name.className = 'cmp-name';
          name.innerHTML = '<i class="dot dot-' + o.key + '" aria-hidden="true"></i>' + o.label + ' <span class="cmp-rate">' + pctText + '</span>';
          var amt = document.createElement('span');
          amt.className = 'cmp-amount';
          amt.textContent = amountText;
          btn.appendChild(name);
          btn.appendChild(amt);
          btn.addEventListener('click', function () {
            state.prepay = o.key;
            render();
          });
          cmpWrap.appendChild(btn);
        });
      }

      // 연도별 감가 예상표
      var tbody = $('#tax-year-list');
      if (tbody) {
        tbody.innerHTML = '';
        r.schedule.forEach(function (row) {
          var tr = document.createElement('tr');
          var yearText = row.flat ? (row.year + '년 이후') : (row.capped ? (row.year + '년~') : (row.year + '년'));
          var agePctText = row.flat ? '경감 없음' : (row.ageText + ' · ' + row.pctText);
          tr.innerHTML = '<th scope="row">' + yearText + '</th>'
            + '<td>' + agePctText + '</td>'
            + '<td>' + fmtWon(row.tax) + '</td>'
            + '<td>' + fmtWon(row.edu) + '</td>'
            + '<td>' + fmtWon(row.total) + '</td>';
          tbody.appendChild(tr);
        });
        var years = r.schedule.map(function (x) { return x.year; });
        var label = r.isEv
          ? '연도별 자동차세 예상표 보기 (2027년 이후 매년 같아요)'
          : '연도별 자동차세 감가 예상표 보기 (' + years[0] + '~' + years[years.length - 1] + '년)';
        $('#tax-year-summary').textContent = label;
      }

      $('#tax-copy').setAttribute('data-text', buildTaxText(r));
      setMiniState('tax', '2027년 자동차세 총액', fmtWon(r.totalAfter), '#panel-tax .result-card');
      return r;
    }

    function ccButtonsSync() {
      ccRange.disabled = state.isEv;
      ccNum.disabled = state.isEv;
    }

    function setCc(v, fromInput) {
      var parsed = Math.round(Number(v) || 0);
      var clamped = clamp(parsed, 600, 6000);
      state.cc = clamped;
      if (!fromInput && ccNum) ccNum.value = fmt(clamped);
      var hint = $('#tax-cc-hint');
      if (hint) {
        if (parsed > 6000) { hint.textContent = '5,000cc를 넘는 승용차는 드물어요. 6,000cc로 맞췄어요.'; hint.classList.add('is-warn'); }
        else if (parsed < 600) { hint.textContent = '최소 600cc부터 계산할 수 있어요. 600cc로 맞췄어요.'; hint.classList.add('is-warn'); }
        else { hint.textContent = ccHintDefault; hint.classList.remove('is-warn'); }
      }
      render();
    }

    ccRange.addEventListener('input', function () { setCc(Number(ccRange.value), false); });
    ccNum.addEventListener('input', function () {
      if (ccNum.value === '') return;
      setCc(parseDigits(ccNum.value), true);
    });
    ccNum.addEventListener('blur', function () { ccNum.value = fmt(state.cc); });
    chips.forEach(function (c) {
      c.addEventListener('click', function () {
        var hint = $('#tax-cc-hint');
        if (hint) { hint.textContent = ccHintDefault; hint.classList.remove('is-warn'); }
        setCc(Number(c.getAttribute('data-tax-cc')), false);
      });
    });

    evButtons.forEach(function (b) {
      b.addEventListener('click', function () {
        state.isEv = b.getAttribute('data-tax-ev') === '1';
        render();
      });
    });
    regYearSel.addEventListener('change', function () { state.regYear = clamp(Number(regYearSel.value), 1900, STANDARDS.taxYear); render(); });
    regMonthSel.addEventListener('change', function () { state.regMonth = clamp(Number(regMonthSel.value), 1, 12); render(); });
    prepayButtons.forEach(function (b) {
      b.addEventListener('click', function () { state.prepay = b.getAttribute('data-tax-prepay'); render(); });
    });

    $('#tax-copy').addEventListener('click', function () {
      copyText($('#tax-copy').getAttribute('data-text')).then(function (ok) {
        showToast(ok ? '계산 결과를 복사했어요' : '복사에 실패했어요. 길게 눌러 복사해 주세요');
      });
    });
    $('#tax-share').addEventListener('click', function () {
      shareOrCopy($('#tax-copy').getAttribute('data-text')).then(function (res) {
        if (res === 'copied') showToast('공유할 내용을 복사했어요');
        else if (res === 'failed') showToast('공유에 실패했어요');
      });
    });

    render();
  }

  /* ---------- 취득세 ---------- */
  function initAcq() {
    var state = { price: 35000000, carType: 'passenger', power: 'ice', purchase: 'new', vatIncluded: true, electricKey: 'y2027Amended' };
    var priceRange = $('#acq-price-range');
    var priceNum = $('#acq-price-num');
    var vatCheck = $('#acq-vat');
    var typeSel = $('#acq-type');
    var powerSel = $('#acq-power');
    var elecField = $('#acq-elec-field');
    var elecButtons = $all('[data-acq-elec]');
    var purchaseButtons = $all('[data-acq-purchase]');
    var chips = $all('[data-acq-price]');
    var cmpWrap = $('#acq-compare');

    function render() {
      var r = computeAcquisition(state);

      priceRange.value = String(clamp(state.price, Number(priceRange.min), Number(priceRange.max)));
      setRangeFill(priceRange);
      if (document.activeElement !== priceNum) priceNum.value = fmt(state.price);
      purchaseButtons.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-acq-purchase') === state.purchase); });
      chips.forEach(function (c) { c.classList.toggle('is-active', Number(c.getAttribute('data-acq-price')) === state.price); });
      typeSel.value = state.carType;
      powerSel.value = state.power;
      vatCheck.checked = state.vatIncluded;
      elecField.hidden = state.power !== 'electric';
      elecButtons.forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-acq-elec') === state.electricKey); });

      $('#acq-type-note').textContent = STANDARDS.acquisition.carTypes[state.carType].note;
      $('#acq-power-note').textContent = state.power === 'electric'
        ? '전기차 취득세 감면 개정안이 2026년 12월 29일 국회 본회의를 통과하고 12월 31일 임시국무회의에서 의결·공포돼 2027년 1월 1일부터 시행 확정됐어요. 2027년 90만 원·2028~2029년 70만 원이고 감면 기한은 2029년 12월 31일까지예요.'
        : (state.power === 'hydrogen'
          ? '수소전기차는 2027년 12월 31일까지 140만 원 한도로 감면돼요.'
          : '하이브리드 취득세 감면(40만 원)은 2024년 12월 31일 취득분으로 끝났어요.');

      // 결과
      $('#acq-std').textContent = '2027년 기준 · 지방세법 제12조 · 표준세율 · 10원 미만 절사';
      $('#acq-pill').textContent = r.reduction > 0 ? (r.reductionLabel + ' −' + fmtWon(r.reduction)) : '감면 없음';
      $('#acq-pill').setAttribute('data-kind', r.reductionKind);
      $('#acq-total').textContent = fmtWon(r.payable);
      $('#acq-total-words').textContent = approxManwon(r.payable) + ' · 과세표준 ' + fmtWon(r.base) + ' × ' + (Math.round(r.rate * 1000) / 10) + '%' + (r.reduction > 0 ? ' − 감면 ' + fmtWon(r.reduction) : '');

      $('#acq-price').textContent = fmtWon(r.price);
      $('#acq-price-detail').textContent = r.vatIncluded ? '부가세 포함 금액' : (r.purchase === 'used' ? '중고차 매매 금액 (부가세 없음)' : '과세표준(부가세 제외) 직접 입력');
      $('#acq-base').textContent = fmtWon(r.base);
      $('#acq-base-detail').textContent = r.vat > 0 ? ('부가가치세 ' + fmtWon(r.vat) + ' 제외 (÷ 1.1)') : '금액 그대로 과세표준';
      $('#acq-rate').textContent = (Math.round(r.rate * 1000) / 10) + '%';
      $('#acq-rate-detail').textContent = r.carTypeLabel + ' (지방세법 제12조 제1항 제2호)';
      $('#acq-computed').textContent = fmtWon(r.computed);

      var reduceRow = $('#acq-reduce-row');
      if (r.reduction > 0) {
        reduceRow.hidden = false;
        $('#acq-reduce').textContent = '−' + fmtWon(r.reduction);
        $('#acq-reduce-detail').textContent = r.reductionDetail;
      } else {
        reduceRow.hidden = true;
      }

      $('#acq-summary').textContent = r.reduction > 0 ? (r.reductionLabel + ' 적용 후') : '감면 없음';
      $('#acq-total2').textContent = fmtWon(r.payable);

      // 판정 문구
      var v = '';
      if (r.power === 'electric') {
        if (state.electricKey === 'y2027Amended') {
          v = '2027년 전기차 감면 한도는 90만 원이에요. 2026년(140만 원)보다 50만 원 적어요. 지방세특례제한법 개정안이 2026년 12월 29일 국회 본회의에서 만장일치(재석 231명·찬성 231명)로 통과되고 12월 31일 임시국무회의에서 의결·공포돼 2027년 1월 1일부터 시행 확정됐어요. 2028~2029년은 70만 원이에요.';
        } else if (state.electricKey === 'y2027Sunset') {
          v = '2030년 1월 1일 취득분부터는 감면이 0원이에요. 감면 기한이 2029년 12월 31일까지라 그 뒤 취득분은 재입법 전까지 취득세 전액을 내요. 6,000만 원 전기차(과세표준 기준)면 2026년 280만 원 → 2030년 420만 원이에요.';
        } else {
          v = '2026년 12월 31일까지 취득분은 140만 원 한도로 감면됐어요. 2027년 취득분부터는 90만 원(2028~2029년 70만 원)이에요. 2026년 12월 31일 의결·공포된 개정안으로 2027년 1월 1일부터 시행됐어요.';
        }
        if (r.carType === 'compact') v += ' 경차(75만 원)와 전기차 감면은 중복 적용되지 않아 큰 것 하나만 적용돼요.';
      } else if (r.reductionKind === 'compact') {
        v = '경차는 세율 4%에 산출세액 75만 원까지 감면돼요(산출세액이 75만 원 이하면 면제). 기한은 2027년 12월 31일까지이고, 취득일부터 1년 안에 영업용으로 쓰면 감면세액이 추징돼요.';
      } else if (r.power === 'hydrogen') {
        v = '수소전기차는 2027년 12월 31일까지 140만 원 한도로 감면돼요(지방세특례제한법 제66조 제5항).';
      } else if (r.smallExempt) {
        v = '과세표준이 50만 원 이하라 취득세를 내지 않아요(지방세법 제17조). 이 경우에도 등록에 따른 등록면허세는 따로 붙을 수 있어요.';
      } else if (r.carType === 'vanTruck') {
        v = '비영업용 승합·화물차는 5%예요. 경형 승합·화물차는 2027년 12월 31일까지 취득세가 전액 면제돼요(지방세특례제한법 제67조 제2항).';
      } else if (r.carType === 'business') {
        v = '영업용 자동차는 4%예요. 영업용은 해마다 내는 자동차세도 비영업용보다 훨씬 적어요.';
      } else {
        v = '비영업용 승용차는 7%예요. 취득세는 계약일이 아니라 사실상 취득한 때(잔금 지급·소유권 이전)를 기준으로 매겨요.';
      }
      if (r.purchase === 'used' && !r.smallExempt) {
        v += ' 중고차는 신고한 매매금액과 시가표준액 중 큰 금액이 과세표준이에요.';
      } else if (r.purchase === 'new' && r.vatIncluded) {
        v += ' 신차 표시가에 포함된 부가가치세는 빼고 계산했어요.';
      }
      $('#acq-verdict').textContent = v;

      // 전기차 감면 기준별 비교
      if (cmpWrap) {
        cmpWrap.hidden = r.compare.length === 0;
        cmpWrap.innerHTML = '';
        if (r.compare.length) {
          var title = document.createElement('p');
          title.className = 'compare-title';
          title.innerHTML = '같은 차, 기준별 낼 취득세 <span class="muted">눌러서 바꿔 보기</span>';
          cmpWrap.appendChild(title);
          r.compare.forEach(function (c) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'cmp-row' + (c.active ? ' is-active' : '');
            btn.setAttribute('data-acq-elec-cmp', c.key);
            btn.setAttribute('aria-pressed', c.active ? 'true' : 'false');
            btn.innerHTML = '';
            var name = document.createElement('span');
            name.className = 'cmp-name';
            name.innerHTML = '<i class="dot dot-elec-' + c.key + '" aria-hidden="true"></i>' + c.label + ' <span class="cmp-rate">' + (c.limit > 0 ? '감면 ' + fmt(Math.round(c.limit / 10000)) + '만' : '감면 없음') + '</span>';
            var amt = document.createElement('span');
            amt.className = 'cmp-amount';
            amt.textContent = fmtWon(c.payable);
            btn.appendChild(name);
            btn.appendChild(amt);
            btn.addEventListener('click', function () {
              state.electricKey = c.key;
              render();
            });
            cmpWrap.appendChild(btn);
          });
        }
      }

      $('#acq-copy').setAttribute('data-text', buildAcqText(r));
      setMiniState('acquisition', '낼 취득세', fmtWon(r.payable), '#panel-acquisition .result-card');
      return r;
    }

    function setPrice(v, fromInput) {
      var parsed = Math.round(Number(v) || 0);
      var clamped = clamp(parsed, 0, 500000000);
      state.price = clamped;
      if (!fromInput && priceNum) priceNum.value = fmt(clamped);
      render();
    }

    priceRange.addEventListener('input', function () { setPrice(Number(priceRange.value), false); });
    priceNum.addEventListener('input', function () {
      if (priceNum.value === '') return;
      setPrice(parseDigits(priceNum.value), true);
    });
    priceNum.addEventListener('blur', function () { priceNum.value = fmt(state.price); });
    chips.forEach(function (c) {
      c.addEventListener('click', function () { setPrice(Number(c.getAttribute('data-acq-price')), false); });
    });
    purchaseButtons.forEach(function (b) {
      b.addEventListener('click', function () {
        state.purchase = b.getAttribute('data-acq-purchase');
        state.vatIncluded = state.purchase === 'new';
        render();
      });
    });
    vatCheck.addEventListener('change', function () { state.vatIncluded = vatCheck.checked; render(); });
    typeSel.addEventListener('change', function () { state.carType = typeSel.value; render(); });
    powerSel.addEventListener('change', function () { state.power = powerSel.value; render(); });
    elecButtons.forEach(function (b) {
      b.addEventListener('click', function () { state.electricKey = b.getAttribute('data-acq-elec'); render(); });
    });

    $('#acq-copy').addEventListener('click', function () {
      copyText($('#acq-copy').getAttribute('data-text')).then(function (ok) {
        showToast(ok ? '계산 결과를 복사했어요' : '복사에 실패했어요. 길게 눌러 복사해 주세요');
      });
    });
    $('#acq-share').addEventListener('click', function () {
      shareOrCopy($('#acq-copy').getAttribute('data-text')).then(function (res) {
        if (res === 'copied') showToast('공유할 내용을 복사했어요');
        else if (res === 'failed') showToast('공유에 실패했어요');
      });
    });

    render();
  }

  function init() {
    initTabs();
    initTax();
    initAcq();
    initMiniBar();
  }

  /* 쿠팡 파트너스 링크 클릭 추적 — Google 태그(GA4)로 partner_click 이벤트 전송 (이벤트 위임 1블록) */
  function bindPartnerTracking() {
    document.addEventListener('click', function (e) {
      var el = e.target && e.target.closest ? e.target.closest('a[href*="link.coupang.com"]') : null;
      if (!el) return;
      if (typeof gtag === 'function') {
        gtag('event', 'partner_click', {
          link_url: el.href,
          link_text: el.textContent.trim().slice(0, 60),
          page_path: location.pathname
        });
      }
    });
  }

  bindPartnerTracking();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof window !== 'undefined' ? window : this);
