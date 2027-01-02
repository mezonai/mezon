import {
	VIETNAM_BANKS,
	applyTextBankTransfer,
	crc16Ccitt,
	detectBankTransferInPayload,
	detectBankTransferInText,
	extractBankTransfer,
	extractImageBankTransfer,
	parseVietQr
} from './bankTransfer';
import { scanQrCode } from './imageQrDetector';

function buildTestVietQr(params: { bin: string; acc: string; svc?: 'QRIBFTTA' | 'QRIBFTTC'; am?: string; name?: string; tn?: string }): string {
	const tlv = (id: string, val: string) => `${id}${String(val.length).padStart(2, '0')}${val}`;
	const beneficiary = tlv('00', params.bin) + tlv('01', params.acc);
	const tag38 = tlv('38', tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', params.svc ?? 'QRIBFTTA'));
	const dynamic = Boolean(params.am || params.tn);
	let body = tlv('00', '01') + tlv('01', dynamic ? '12' : '11') + tag38 + tlv('53', '704');
	if (params.am) body += tlv('54', params.am);
	body += tlv('58', 'VN');
	if (params.name) body += tlv('59', params.name);
	if (params.tn) body += tlv('62', tlv('08', params.tn));
	const header = `${body}6304`;
	return header + crc16Ccitt(header);
}

describe('bankTransfer utilities', () => {
	it('registers all 38 Vietnamese banks with unique 6-digit BINs', () => {
		expect(VIETNAM_BANKS).toHaveLength(38);
		const bins = new Set(VIETNAM_BANKS.map((b) => b.bin));
		expect(bins.size).toBe(38);
		VIETNAM_BANKS.forEach((b) => expect(b.bin).toMatch(/^\d{6}$/));
	});

	it('parses static and dynamic NAPAS EMVCo VietQR strings and rejects bad CRCs', () => {
		const staticQr = buildTestVietQr({ bin: '970407', acc: '1028984042' });
		expect(parseVietQr(staticQr)).toEqual({
			bin: '970407',
			acc: '1028984042'
		});

		const dynamicCardQr = buildTestVietQr({
			bin: '970436',
			acc: '9704361234567890',
			svc: 'QRIBFTTC',
			am: '180000',
			name: 'NGUYEN VAN A',
			tn: 'thanh toan tien com'
		});
		expect(parseVietQr(dynamicCardQr)).toEqual({
			bin: '970436',
			acc: '9704361234567890',
			svc: 'QRIBFTTC',
			am: '180000',
			name: 'NGUYEN VAN A',
			tn: 'thanh toan tien com'
		});

		const tampered = `${staticQr.slice(0, -1)}${staticQr.endsWith('A') ? 'B' : 'A'}`;
		expect(parseVietQr(tampered)).toBeUndefined();
		expect(parseVietQr('https://mezon.ai/invite/123456')).toBeUndefined();
	});

	it('detects bank aliases and account/card numbers in Vietnamese chat messages', () => {
		expect(detectBankTransferInText('tcb stk 1028984042')).toEqual({
			bin: '970407',
			acc: '1028984042'
		});
		expect(detectBankTransferInText('Chuyển vào VCB, số tài khoản: 1028 984 042 giúp mình nhé')).toEqual({
			bin: '970436',
			acc: '1028984042'
		});
		expect(detectBankTransferInText('Ngân hàng Quân đội\nSTK: 0987654321')).toEqual({
			bin: '970422',
			acc: '0987654321'
		});
		expect(detectBankTransferInText('tcb 9704071234567890')).toEqual({
			bin: '970407',
			acc: '9704071234567890',
			svc: 'QRIBFTTC'
		});
		expect(detectBankTransferInText('mb bank stk: NGUYENVANA1')).toEqual({
			bin: '970422',
			acc: 'NGUYENVANA1'
		});
	});

	it('guards against false positives (MB units, currency, dates, phones, ambiguous short aliases, code/links/E2EE)', () => {
		expect(detectBankTransferInText('file nặng 50MB mã 12345678')).toBeUndefined();
		expect(detectBankTransferInText('tốc độ mạng 100mb/s id 12345678')).toBeUndefined();
		expect(detectBankTransferInText('tcb 1.500.000')).toBeUndefined();
		expect(detectBankTransferInText('tcb 500000đ')).toBeUndefined();
		expect(detectBankTransferInText('vcb 2026-12-16')).toBeUndefined();
		expect(detectBankTransferInText('tcb sđt: 0987654321')).toBeUndefined();
		expect(detectBankTransferInText('mua bánh cake đơn 123456')).toBeUndefined();
		expect(detectBankTransferInText('cake stk 0987654321')).toEqual({
			bin: '546034',
			acc: '0987654321'
		});

		const codeText = 'tcb stk 1028984042';
		expect(
			detectBankTransferInPayload({
				t: codeText,
				mk: [{ type: 'c' as never, s: 0, e: codeText.length }]
			})
		).toBeUndefined();

		expect(
			detectBankTransferInPayload({
				t: 'tcb stk 1028984042',
				e2ee: 1
			})
		).toBeUndefined();
	});

	it('reads a number as an account after an account label, or when it has 9 or more digits right beside a bank name', () => {
		expect(detectBankTransferInText('ck 200000 qua tcb')).toBeUndefined();
		expect(detectBankTransferInText('OTP 482913 Vietcombank')).toBeUndefined();
		expect(detectBankTransferInText('VCB 16.12.2026')).toBeUndefined();
		expect(detectBankTransferInText('tcb 1028984042')).toEqual({ bin: '970407', acc: '1028984042' });
		expect(detectBankTransferInText('stk 19035883 770012345 vcb')).toBeUndefined();
		expect(detectBankTransferInText('mã đơn 123456789 vcb')).toBeUndefined();
		expect(detectBankTransferInText('chuyển 500,000 102898404 VCB')).toBeUndefined();
		expect(detectBankTransferInText('tháng 12 1903 5883 7700 TCB')).toBeUndefined();
		expect(detectBankTransferInText('SĐT VCB\n0987654321')).toBeUndefined();
		expect(detectBankTransferInText('Số dư VCB, 152345678')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb 190358837700 sang 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('Quỹ 2026 1903 5883 7700 TCB')).toBeUndefined();
		expect(detectBankTransferInText('chuyển 1000 1903 5883 7700 TCB')).toBeUndefined();
		expect(detectBankTransferInText('Ngày: 16 1903 5883 7700 TCB')).toBeUndefined();
		expect(detectBankTransferInText('TCB 12 1903 5883 7700')).toBeUndefined();
		expect(detectBankTransferInText('Tổng đài Vietcombank: 024 3824 3524')).toBeUndefined();
		expect(detectBankTransferInText('lh VCB: 0987654321')).toBeUndefined();
		expect(detectBankTransferInText('Đơn #261231987654 VCB')).toBeUndefined();
		expect(detectBankTransferInText('SĐT:\nVCB 0987654321')).toBeUndefined();
		expect(detectBankTransferInText('VCB: 0987654321 (zalo)')).toBeUndefined();
		expect(detectBankTransferInText('VCB 261231987654 (mã đơn)')).toBeUndefined();
		expect(detectBankTransferInText('tcb 190358837700 hoặc 190358837799 mà')).toBeUndefined();
		expect(detectBankTransferInText('SĐT: 0987654321\nVCB 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('Đơn #12345\nVCB 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('Hóa đơn 500.000\nVCB 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('VCB 1028984042 mà')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('anh Tuấn 1903 5883 7700 12 tcb')).toEqual({ bin: '970407', acc: '19035883770012' });
		expect(detectBankTransferInText('vcb 4791 100956')).toEqual({ bin: '970436', acc: '4791100956' });
		expect(detectBankTransferInText('stk vcb 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('acb stk 482913')).toEqual({ bin: '970416', acc: '482913' });
		expect(detectBankTransferInText('tcb stk: 1028984042, ck 25000000')).toEqual({ bin: '970407', acc: '1028984042' });
	});

	it('allows only bank names between the account label and the number, and never a round amount after them', () => {
		expect(detectBankTransferInText('tk vcb còn 2500000')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào tài khoản vcb 300000 nhé')).toBeUndefined();
		expect(detectBankTransferInText('vcb stk nguyen van a 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('stk ngân hàng vcb: 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('vcb stk: 1028984000')).toEqual({ bin: '970436', acc: '1028984000' });
	});

	it('does not read a balance, an OTP or an amount after an account label as an account', () => {
		expect(detectBankTransferInText('vcb, số dư tk: 2500000')).toBeUndefined();
		expect(detectBankTransferInText('OTP đăng nhập tài khoản VCB: 482913')).toBeUndefined();
		expect(detectBankTransferInText('số dư tài khoản VCB: 5.432.100')).toBeUndefined();
		expect(detectBankTransferInText('vcb stk 5.432.100')).toBeUndefined();
		expect(detectBankTransferInText('vcb tk: 2500000')).toBeUndefined();
		expect(detectBankTransferInText('vcb, mã xác nhận stk: A1B2C3')).toBeUndefined();
		expect(detectBankTransferInText('số dư còn 2tr, ck vào stk vcb 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('đừng gửi OTP cho ai\nstk vcb 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
	});

	it('reads one to five digits before MB as a file size even next to an account label', () => {
		expect(detectBankTransferInText('bill nặng 12 MB, VCB stk: 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('VCB nhé, bill nặng 12 MB, stk: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('bill nặng 12.5 MB, stk: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('stk 1028 984 042 MB')).toEqual({ bin: '970422', acc: '1028984042' });
		expect(detectBankTransferInText('phòng 302\nMB stk 1028984042')).toEqual({ bin: '970422', acc: '1028984042' });
		expect(detectBankTransferInText('1. MB stk 1028984042')).toEqual({ bin: '970422', acc: '1028984042' });
	});

	it('takes an alphanumeric account only after stk or so tai khoan, and never an amount', () => {
		expect(detectBankTransferInText('vcb tk: 250000k')).toBeUndefined();
		expect(detectBankTransferInText('vcb stk: 250000k')).toBeUndefined();
		expect(detectBankTransferInText('vcb stk: 2tr500')).toBeUndefined();
		expect(detectBankTransferInText('mượn tk admin123 để test VCB')).toBeUndefined();
		expect(detectBankTransferInText('mb bank số tài khoản: VQRQ123456')).toEqual({ bin: '970422', acc: 'VQRQ123456' });
	});

	it('needs bank context for aliases that are everyday words', () => {
		expect(detectBankTransferInText('MB pro M3 giá 45000000')).toBeUndefined();
		expect(detectBankTransferInText('MB pro M3 trả góp thẻ 9704221234567890')).toBeUndefined();
		expect(detectBankTransferInText('mb 9704221234567890')).toEqual({ bin: '970422', acc: '9704221234567890', svc: 'QRIBFTTC' });
		expect(detectBankTransferInText('Quân đội stk 0987654321')).toEqual({ bin: '970422', acc: '0987654321' });
	});

	it('reads an account typed right after the colon of its label', () => {
		expect(detectBankTransferInText('vcb stk:1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('STK:1028 984 042 VCB')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('vcb số tài khoản:1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('tcb sđt:0987654321')).toBeUndefined();
		expect(detectBankTransferInText('vcb tk:2500000')).toBeUndefined();
		expect(detectBankTransferInText('OTP đăng nhập tài khoản VCB:482913')).toBeUndefined();
	});

	it('sends bk only when the message has exactly one account', () => {
		expect(detectBankTransferInText('STK: 1028984042, MB STK: 1234567890')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028984042 - MB stk 1234567890')).toBeUndefined();
		expect(detectBankTransferInText('VCB, stk 1028984042 MB stk 1234567890')).toBeUndefined();
		expect(detectBankTransferInText('VCB\nstk 1028984042\nMB\nstk 1234567890')).toBeUndefined();
		expect(detectBankTransferInText('MoMo stk 0987654321\nVCB - Nguyễn Văn A: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('stk 1028984042\nVCB - Nguyễn Văn A - 0987654321')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('stk 1028984042 ngân hàng VCB, tk 1234567890 ngân hàng MB')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, MB 1234567890')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, MB 1234 567 890')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, MB 0987 654321')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, MB, 1234567890')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, MB STK: 1903588377 0012')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, ACB 12345678')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, ACB 1234 5678')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, ACB 482913')).toBeUndefined();
		expect(detectBankTransferInText('STK 1028984042 ACB 12345678')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, MB 123.456.7890')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042\nMB\n1234567890')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042\nACB\n12345678')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028984042, nhắc lại stk 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('STK 1028984042 VCB\n0987654321')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('STK 1028984042 VCB, 0987654321')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('STK 1028984042 VCB 500.000.000')).toEqual({ bin: '970436', acc: '1028984042' });
	});

	it('keeps the bank when an amount or a date follows it', () => {
		const vcb = { bin: '970436', acc: '1028984042' };
		expect(detectBankTransferInText('STK: 1028984042, VCB 500000')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042, VCB 500 000')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042, VCB 154500đ')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nNgân hàng: VCB\n500000')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nNgân hàng: VCB\n1.500.000')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nNgân hàng: VCB\n100000000đ')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nNgân hàng: VCB\n154500 đồng')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nNgân hàng: VCB\n154500 đ')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042, VCB 154500 đồng tiền cơm')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nNgan hang: VCB\n154500 dong')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042, ACB 12345678 đóng quỹ')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042, ACB 12345678 đ/c Nam')).toBeUndefined();
		expect(detectBankTransferInText('STK: 1028984042\nNgân hàng: VCB\n16-12-2026')).toEqual(vcb);
		expect(detectBankTransferInText('stk VCB\n1028984042')).toEqual(vcb);
	});

	it('sends bk only when the message has exactly one bank', () => {
		expect(detectBankTransferInText('VCB stk 1028984042 MB')).toBeUndefined();
		expect(detectBankTransferInText('mình dùng MB, stk 1028984042 VCB')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào VCB stk 1028984042 từ MB nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào ngân hàng Quân đội stk 1234567890 từ VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào Quân đội stk 1234567890 từ VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào Quân đội, stk 1234567890 từ VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển tới Quân đội - stk 1234567890 từ VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào Quân đội\nstk 1234567890 từ VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('Quân đội stk 1234567890 VCB')).toBeUndefined();
		expect(detectBankTransferInText('Quân đội, stk 1234567890 VCB')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028984042 An Bình')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('Vietcombank (VCB) stk 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
	});

	it('never pairs an account with the bank the money comes from', () => {
		const vcb = { bin: '970436', acc: '1028984042' };
		expect(detectBankTransferInText('chuyển vào stk 1028984042 từ VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ VCB sang stk 1028984042 nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào stk 1028984042 từ tài khoản VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ ngân hàng Quân đội sang stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ app VCB sang stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ ví VCB sang stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('chuyển bằng VCB vào stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('chuyển vào stk 1028984042 bằng app VCB nhé')).toBeUndefined();
		expect(detectBankTransferInText('transfer from VCB to stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700 sang tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700 về tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700, sang tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700 -> tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700 500k sang tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700 của em sang tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700 cho tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ tcb stk 190358837700 về 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('Từ: tcb stk 190358837700\nĐến: tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('Từ: tcb, stk 190358837700\nĐến: tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('Từ: ngân hàng tcb stk 190358837700\nĐến: tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('Từ: stk 190358837700 (tcb)\nĐến: tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('Từ: tcb - stk 190358837700\nĐến: tcb 190358837799')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ acb stk 190358837700 về acb 482913')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ acb stk 190358837700 về acb 4829 13 nhé')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ acb stk 190358837700 về acb 2012 3456')).toBeUndefined();
		expect(detectBankTransferInText('chuyển từ acb stk 190358837700 về acb 2015 89')).toBeUndefined();
		expect(detectBankTransferInText('anh Tú VCB stk 1028984042 cho nhóm A, anh Nam VCB stk 1028984099 cho nhóm B')).toBeUndefined();
		expect(detectBankTransferInText('ck bằng vcb stk 1028984042 cho em')).toEqual(vcb);
		expect(detectBankTransferInText('anh Tú VCB stk 1028984042, sđt 0987654321')).toEqual(vcb);
		expect(detectBankTransferInText('anh Tú VCB stk 1028984042\n0987654321')).toEqual(vcb);
		expect(detectBankTransferInText('thứ tư: VCB stk 1028984042 tối nay')).toEqual(vcb);
		expect(detectBankTransferInText('ck bằng stk 1028984042, VCB tối nay')).toEqual(vcb);
		expect(detectBankTransferInText('Thanh toán bằng:\nNgân hàng VCB\nSTK: 1028984042')).toEqual(vcb);
		expect(detectBankTransferInText('Thanh toán bằng:\nNgân hàng VCB\nSTK: 1028984042\nNội dung: 2026 12 31')).toEqual(vcb);
		expect(detectBankTransferInText('Thanh toán bằng: VCB stk 1028984042, Học phí 2026-2027')).toEqual(vcb);
		expect(detectBankTransferInText('Thanh toán bằng: VCB stk 1028984042, Học phí 2026-27')).toEqual(vcb);
		expect(detectBankTransferInText('Vé điện tử: VCB\nSTK: 1028984042\n0987654321')).toEqual(vcb);
		expect(detectBankTransferInText('Ngân hàng Đầu tư và Phát triển\nstk 1028984042')).toEqual({ bin: '970418', acc: '1028984042' });
		expect(detectBankTransferInText('chuyển vào VCB, stk 1028984042 từ VCB nhé')).toEqual(vcb);
		expect(detectBankTransferInText('anh Tú VCB stk 1028984042')).toEqual(vcb);
	});

	it('pairs an account only with a bank that stands right beside it', () => {
		const vcb = { bin: '970436', acc: '1028984042' };
		expect(detectBankTransferInText('mở app VCB chuyển vào stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('VCB lỗi rồi, gửi vào stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('gửi vào stk 1028984042 nhé, VCB lỗi rồi')).toBeUndefined();
		expect(detectBankTransferInText('gửi vào stk 1028984042, tại VCB lỗi rồi')).toBeUndefined();
		expect(detectBankTransferInText('stk 1028984042 (VCB)')).toEqual(vcb);
		expect(detectBankTransferInText('stk 1028984042 tại VCB')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nTại ngân hàng: VCB')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nNH: VCB')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nTên ngân hàng: VCB')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nTên NH: VCB')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nTên TK: Nguyễn Văn A\nTên ngân hàng: VCB')).toEqual(vcb);
		expect(detectBankTransferInText('STK: 1028984042\nChủ TK: Nguyễn Văn A\nNgân hàng: VCB')).toEqual(vcb);
		expect(detectBankTransferInText('Ngân hàng thụ hưởng: VCB\nTên người thụ hưởng: Nguyễn Văn A\nSTK: 1028984042')).toEqual(vcb);
		expect(detectBankTransferInText('Ngân hàng TMCP Ngoại thương Việt Nam\nSTK: 1028984042')).toEqual(vcb);
	});

	it('does not read a holder name as a bank', () => {
		const vcb = { bin: '970436', acc: '1028984042' };
		expect(detectBankTransferInText('VCB, Chủ TK: NGUYỄN AN BÌNH, STK: 1028984042')).toEqual(vcb);
		expect(detectBankTransferInText('VCB, Chủ TK: TRẦN TIẾN PHONG, STK: 1028984042')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 TRAN AN BINH')).toEqual(vcb);
		expect(detectBankTransferInText('STK 1028984042 NGUYEN AN BINH VCB')).toBeUndefined();
		expect(detectBankTransferInText('Chủ TK: NGUYỄN AN BÌNH, STK: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('NGUYEN AN BINH STK 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('Ngân hàng: Tiên Phong\nChủ TK: Nguyễn An Bình\nSTK: 1028984042')).toEqual({
			bin: '970423',
			acc: '1028984042'
		});
	});

	it('does not read a receiver name as a bank, but keeps the receiving bank', () => {
		const mb = { bin: '970422', acc: '0987654321' };
		expect(detectBankTransferInText('Người nhận: Tiến Phong, STK: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('Người nhận:\nTiến Phong\nSTK: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('Thụ hưởng: An Bình, STK: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('Khách hàng: An Bình, STK: 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('tôi An Bình stk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('VCB, người nhận: An Bình, STK: 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('VCB\nNguyễn An Bình\nstk 1028984042')).toBeUndefined();
		expect(detectBankTransferInText('Ngân hàng thụ hưởng: Quân đội\nSTK: 0987654321')).toEqual(mb);
	});

	it('reads an everyday bank name after a transfer preposition', () => {
		expect(detectBankTransferInText('Chuyển vào Quân đội stk 0987654321')).toEqual({ bin: '970422', acc: '0987654321' });
		expect(detectBankTransferInText('CK qua Ngoại thương stk 1028984042')).toEqual({ bin: '970436', acc: '1028984042' });
	});

	it('keeps the account when a clear amount or a date follows it', () => {
		const vcb = { bin: '970436', acc: '1028984042' };
		expect(detectBankTransferInText('VCB stk 1028984042 500.000')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 1.500.000,00')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 - 500k')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 2 triệu')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500000 vnd')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028 984 042 500.000đ')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 16/12')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 16-12')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 10h30')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500 nghìn')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500 ngàn')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500000 đồng')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 154500 đồng')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 154500 ĐỒNG')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 154500 đồng, cảm ơn')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 154500 đồng nhé')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 154500 đ tiền cơm')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500000 đồng cho em')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500 k')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500 đồng')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 500000 d')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 2 củ')).toEqual(vcb);
		expect(detectBankTransferInText('VCB stk 1028984042 đóng quỹ')).toEqual(vcb);
	});

	it('never joins an amount written with commas to a grouped account', () => {
		const tcb = { bin: '970407', acc: '190358837700' };
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 500,000đ')).toEqual(tcb);
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 500,000')).toEqual(tcb);
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 1,500,000đ')).toEqual(tcb);
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 154,500 đồng')).toEqual(tcb);
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 500.000đ')).toEqual(tcb);
		expect(detectBankTransferInText('tcb stk 1903 5883 7700,500k')).toEqual(tcb);
		expect(detectBankTransferInText('VCB stk 1028984042,500k')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('VCB stk 1028 984 042,500k')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 154,500')).toBeUndefined();
		expect(detectBankTransferInText('mb stk 0123 456 789,500')).toBeUndefined();
	});

	it('sends nothing when the digits after an account may still belong to it', () => {
		expect(detectBankTransferInText('tcb stk 1903588377 0012')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903588377-0012')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903588377.0012')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770000')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 đóng quỹ')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770000 đóng quỹ')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 cũ')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 k?')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903588377 123 k?')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903588377 012 k')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903588377 123 đồng ý')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 đồng ý')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 đ/c Nam')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770000 đ/c Nam')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 đồng phục lớp')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770000 đồng phục lớp')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903588377 123 đồng phục lớp')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 đồng thời báo mình')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 đồng giá')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770000 Đồng Văn A')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 ngân hàng Techcombank')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012 Triệu Văn A')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903588377 00-12')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028 984 042 500 nghìn')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028984042 500000')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028984042 154500')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028984042 - 500000')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028 984 042 500000')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028 984 042 50000')).toBeUndefined();
		expect(detectBankTransferInText('acb stk 482913 500000')).toBeUndefined();
	});

	it('sends nothing when a separate number follows a grouped account', () => {
		expect(detectBankTransferInText('VCB stk 1028 984 042 16 tháng 12')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028 984 042 16')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028 984 042 500')).toBeUndefined();
		expect(detectBankTransferInText('mb stk 098 765 4321 16 tháng 12')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 16 tháng 12')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 10 giờ')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 0,5tr')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 1,5tr')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 0 ,5tr')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 500 ,000đ')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 50% cọc trước')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 500₫')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 1-2tr')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 200-300k')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700.1tr')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 500, 000đ')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 0, 5tr')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 50 / người')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 1000-2000k')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 1500 ngan')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 100€')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 2 ly trà sữa')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 16 Dec')).toBeUndefined();
		expect(detectBankTransferInText('acb stk 1234 5678 2 ly trà sữa')).toBeUndefined();
		expect(detectBankTransferInText('vcb 9704 3612 3456 7890 2 ly trà sữa')).toBeUndefined();
		expect(detectBankTransferInText('VCB stk 1028 984 042 tháng 12')).toEqual({ bin: '970436', acc: '1028984042' });
		expect(detectBankTransferInText('VCB stk 1028 984 042 16/12')).toEqual({ bin: '970436', acc: '1028984042' });
	});

	it('keeps grouped accounts whole, and sends nothing instead of a cut account', () => {
		expect(detectBankTransferInText('mb stk 0987 654321')).toEqual({ bin: '970422', acc: '0987654321' });
		expect(detectBankTransferInText('mb stk 098 765 4321')).toEqual({ bin: '970422', acc: '0987654321' });
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 12')).toEqual({ bin: '970407', acc: '19035883770012' });
		expect(detectBankTransferInText('stk 1903 5883 7700 12 TCB')).toEqual({ bin: '970407', acc: '19035883770012' });
		expect(detectBankTransferInText('stk 1903 5883 7700 12 ngân hàng Techcombank')).toEqual({ bin: '970407', acc: '19035883770012' });
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 12 Chủ TK: Nguyễn Văn A')).toEqual({ bin: '970407', acc: '19035883770012' });
		expect(detectBankTransferInText('tcb stk 1903 5883 7700 12\nNguyễn Văn A')).toEqual({ bin: '970407', acc: '19035883770012' });
		expect(detectBankTransferInText('vcb 9704 3612 3456 7890')).toEqual({ bin: '970436', acc: '9704361234567890', svc: 'QRIBFTTC' });
		expect(detectBankTransferInText('tcb stk 1903 5883 770012')).toBeUndefined();
		expect(detectBankTransferInText('tcb stk 19035883 770012')).toBeUndefined();
	});

	it('needs a digit in an alphanumeric account after stk/tk', () => {
		expect(detectBankTransferInText('xin stk chuyen khoan vcb')).toBeUndefined();
	});

	it('restores on edit only a bk that came from the image, not one the old text produced', () => {
		expect(extractImageBankTransfer({ t: 'vcb stk 1028984042', is_qr: 'true', bk: { bin: '970436', acc: '1028984042' } })).toBeUndefined();
		const imageBk = { bin: '970407', acc: '19035883770012', name: 'DANG QUOC VIET' };
		expect(extractImageBankTransfer(JSON.stringify({ t: 'vcb stk 1028984042', is_qr: 'true', bk: imageBk }))).toEqual(imageBk);
		expect(extractImageBankTransfer({ t: 'quét mã này nhé', is_qr: 'true', bk: imageBk })).toEqual(imageBk);
	});

	it('updates and clears bk cleanly when editing message payloads', () => {
		const added = applyTextBankTransfer({ t: 'vcb stk 1028984042' });
		expect(added.bk).toEqual({ bin: '970436', acc: '1028984042' });
		expect(extractBankTransfer(JSON.stringify(added))).toEqual({ bin: '970436', acc: '1028984042' });

		const cleared = applyTextBankTransfer({ ...added, t: 'đã nhận được tiền rồi nhé' });
		expect(cleared.bk).toBeUndefined();
	});

	it('decodes QR matrix payload with Reed-Solomon recovery in scanQrCode', () => {
		const inviteRows = [
			'#######.#.####.#.......##.#######',
			'#.....#...##.##...##....#.#.....#',
			'#.###.#..#.#..#..##..#..#.#.###.#',
			'#.###.#.####...###.#.##...#.###.#',
			'#.###.#.#..#.#..#..#.##...#.###.#',
			'#.....#.#..###.#....#####.#.....#',
			'#######.#.#.#.#.#.#.#.#.#.#######',
			'........#.##..#..#.####.#........',
			'#...#.#######.####..##########..#',
			'##.....#.#.....#.##..#.#.#...##..',
			'#..##.####...####.#....###...#...',
			'#.#..#.###.#.#.##..##.#.###....##',
			'#.#####.#.##.#..#..#..########.##',
			'##.###........#...###...#.....#..',
			'..#..##.#.#..#.#.##.####.#####.#.',
			'...#....####.######..#..######...',
			'#...####.#..###.####.##.#.#.##.#.',
			'.##.#..#....#.##..#....#.#...##..',
			'....######.#.#.###...###...#.#...',
			'##.##...##....##.#####...#.#...#.',
			'#.#...#.##.##.....#.#..#.#####..#',
			'#.#......#......##.#.####.....##.',
			'..##..###..##...#.##.#######.###.',
			'.....#...###.....#####...#..##.##',
			'###..##..#####.####.##..######.#.',
			'........##.##..#.#...#.##...#.#..',
			'#######.###.##.##.#.#...#.#.##...',
			'#.....#.....#..##.....#.#...#..#.',
			'#.###.#.##..##.##.....#.######.##',
			'#.###.#..#..###...####.##.###.##.',
			'#.###.#........#.#..#.....###.#..',
			'#.....#..###.######..#..#.#..#...',
			'#######.##.#.#..#######.#.#..#..#'
		];
		const moduleSize = 4;
		const quiet = 4;
		const width = (inviteRows.length + quiet * 2) * moduleSize;
		const luma = new Uint8Array(width * width).fill(255);
		for (let r = 0; r < inviteRows.length; r++) {
			for (let c = 0; c < inviteRows[r].length; c++) {
				if (inviteRows[r][c] !== '#') continue;
				for (let dy = 0; dy < moduleSize; dy++) {
					for (let dx = 0; dx < moduleSize; dx++) {
						luma[((r + quiet) * moduleSize + dy) * width + (c + quiet) * moduleSize + dx] = 0;
					}
				}
			}
		}
		const clean = scanQrCode(luma, width, width);
		expect(clean.found).toBe(true);
		expect(clean.payload).toBeTruthy();

		for (let r = 15; r <= 17; r++) {
			for (let c = 15; c <= 17; c++) {
				for (let dy = 0; dy < moduleSize; dy++) {
					for (let dx = 0; dx < moduleSize; dx++) {
						luma[((r + quiet) * moduleSize + dy) * width + (c + quiet) * moduleSize + dx] = 255;
					}
				}
			}
		}
		const recovered = scanQrCode(luma, width, width);
		expect(recovered.found).toBe(true);
		expect(recovered.payload).toBe(clean.payload);
	});
});
