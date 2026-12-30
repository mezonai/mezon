import {
	CALENDAR_EVENT_FIELD,
	detectCalendarIntentInText,
	displayCalendarTitle,
	formatCalendarButtonTime,
	formatReminderDateTime,
	getCalendarEventEffectiveEnd,
	getReminderRepeatKey,
	isValidCalendarEventMetadata,
	normalizeCalendarUnixSeconds,
	parseCalendarEventMetadata,
	sanitizeCalendarEventTitle
} from './calendarIntent';

const anchor20261221_1000 = () => new Date(2026, 11, 21, 10, 0, 0, 0);
const localTs = (year: number, month: number, day: number, hour: number, minute: number) =>
	Math.floor(new Date(year, month - 1, day, hour, minute, 0, 0).getTime() / 1000);

describe('calendarIntent', () => {
	it('exports wire field constant', () => {
		expect(CALENDAR_EVENT_FIELD).toBe('cal');
	});

	describe('golden positive cases', () => {
		const anchor = anchor20261221_1000();

		it('detects all 8 golden Vietnamese and English cases', () => {
			const c1 = detectCalendarIntentInText('Mọi người ơi mai 9h sáng họp review sprint nhé', [], anchor);
			expect(c1).toEqual({
				title: 'Họp review sprint',
				start: localTs(2026, 12, 22, 9, 0),
				s: 13,
				e: 24
			});

			const c2 = detectCalendarIntentInText('Toi nay 8h di an nha', [], anchor);
			expect(c2).toMatchObject({
				title: 'Di an',
				start: localTs(2026, 12, 21, 20, 0)
			});
			expect(c2?.end).toBeUndefined();
			expect(c2?.repeat).toBeUndefined();

			const c3 = detectCalendarIntentInText('Thứ 6 tuần sau 14h-15h30 demo cho khách', [], anchor);
			expect(c3).toMatchObject({
				title: 'Demo cho khách',
				start: localTs(2027, 1, 1, 14, 0),
				end: localTs(2027, 1, 1, 15, 30)
			});
			expect(c3?.repeat).toBeUndefined();

			const c4 = detectCalendarIntentInText('T6 9h30 daily standup mỗi tuần', [], anchor);
			expect(c4).toMatchObject({
				title: 'Daily standup',
				start: localTs(2026, 12, 25, 9, 30),
				repeat: 2
			});
			expect(c4?.end).toBeUndefined();

			const c5 = detectCalendarIntentInText('25/12 lúc 14:00', [], anchor);
			expect(c5).toMatchObject({
				title: 'Event',
				start: localTs(2026, 12, 25, 14, 0)
			});

			const c6 = detectCalendarIntentInText('Sau 30p nữa họp quick sync', [], anchor);
			expect(c6).toMatchObject({
				title: 'Họp quick sync',
				start: localTs(2026, 12, 21, 10, 30)
			});

			const c7 = detectCalendarIntentInText('Team sync next Tuesday at 3pm', [], anchor);
			expect(c7).toMatchObject({
				title: 'Team sync',
				start: localTs(2026, 12, 29, 15, 0)
			});

			const c8 = detectCalendarIntentInText('Deadline nộp báo cáo trước 17:00 ngày 23/12', [], anchor);
			expect(c8).toMatchObject({
				title: 'Deadline nộp báo cáo',
				start: localTs(2026, 12, 23, 17, 0)
			});
		});
	});

	describe('negative cases and false-positive guards', () => {
		const anchor = anchor20261221_1000();

		it.each([
			['blank message', '   \n\t  '],
			['no clock time or scheduling cue', 'Mai trời đẹp lắm'],
			['past cue and past timestamp', 'Hôm qua 3h trời mưa to'],
			['duration cue', 'Mất 2h mới fix xong bug'],
			['bare fraction without time or keyword', '3/4 team đồng ý'],
			['bank transfer', 'tcb 1028984042'],
			['version string', 'v2.1.32'],
			['OTP phrase', 'Mã OTP là 123456 lúc 9h'],
			['OTP prefix phrase', 'Gửi mã OTP 123456 trước 9h'],
			['CCCD phrase', 'Mai 9h gửi CCCD 012345678901'],
			['CMND phrase', 'Ngày mai 10h nộp cmnd nhé'],
			['stk phrase', 'Nhớ gửi stk 1903123456 lúc 5h chiều'],
			['so tai khoan phrase', 'Mai 9h gửi so tai khoan cho anh'],
			['so dien thoai phrase', 'Mai 9h gọi số điện thoại 0901234567'],
			['Vietnamese Thu verb', 'Thu tiền họp'],
			['Vietnamese Thu with time', 'Thu lúc 8h sáng'],
			['Vietnamese Thu name', 'Thu cảm ơn mọi người'],
			['Vietnamese homographs thử/này/một', 'Tôi thử cái này một chút nhé'],
			['Vietnamese may vs English May', 'Chiều nay may quá đi làm đúng giờ'],
			['Vietnamese accented homographs', 'Hôm này cái này 2 lần một ngày'],
			['within 60s future gate', 'Hôm nay 10:01 họp'],
			['yesterday omitted year stays past', '20/12 lúc 8h sáng họp'],
			['reviewed fraction 2/3 PR', 'Đã review 2/3 PR rồi'],
			['5G uppercase network abbreviation', 'Gửi qua mạng 5G'],
			['5g lowercase network abbreviation', 'Gửi qua mạng 5g'],
			['date plus 5G abbreviation', 'Mai gửi qua mạng 5G'],
			['date without time plus weak keyword', 'Mai gửi ảnh nhé'],
			['duration verb bay plus bare hour', 'Bay 2h là tới nơi'],
			['past date plus future time does not fall back to today (slash)', '20/12 lúc 14h họp'],
			['past date plus future time does not fall back to today (ISO)', '2026-12-20 mình họp lúc 14h'],
			['unaccented ngay meaning immediately before fraction', 'Gửi ngay 2/3 số lượng'],
			['relative offset without scheduling keyword', 'Sau 30p nữa chắc tạnh mưa'],
			['time with preposition but no scheduling keyword', 'Lúc 14h trời nắng to'],
			['music homograph nhac vs nhac', 'Tối nay nghe nhạc'],
			['tiec homograph regret', 'Tối nay tiếc quá'],
			['nhau homograph together', 'Tối nay đi cùng nhau'],
			['Vietnamese past weekday tuan truoc', 'Thứ 6 tuần trước 14h họp'],
			['Vietnamese past weekday vua roi', 'Thứ 6 vừa rồi 14h họp'],
			['English last Friday', 'Last Friday at 3pm meeting'],
			['English Friday last week', 'Friday last week at 3pm meeting'],
			['English last week on Friday', 'Last week on Friday at 3pm meeting'],
			['Vietnamese negated meeting khong hop', 'mai 9h không họp nhé'],
			['Vietnamese negated meeting ko hop', 'mai 9h ko họp nhé'],
			['Vietnamese unaccented negated meeting khong hop', 'mai 9h khong hop nhe'],
			['Vietnamese cancelled meeting huy', 'Hủy họp 9h mai'],
			['Vietnamese cancelled meeting alternate tone huy', 'Huỷ họp 9h mai'],
			['Vietnamese unaccented cancelled meeting huy', 'Huy hop 9h mai'],
			['Vietnamese off/cancelled meeting nghi', 'mai nghỉ họp 9h'],
			['Vietnamese unaccented nghi hop', 'mai nghi hop 9h'],
			['English cancelled meeting', 'Tomorrow 9am meeting cancelled'],
			['Vietnamese bare ruoi duration unit', 'Mất 2 rưỡi tiếng fix bug'],
			['temporal clause before cancelled clause', 'Mai 9h, hủy họp nhé'],
			['cancelled clause before temporal clause', 'Hủy họp, mai 9h'],
			['bare date/time before English cancelled clause', '25/12 lúc 14:00, meeting cancelled'],
			['inline accented cancellation', 'Mai 9h họp hủy nhé'],
			['inline unaccented cancellation', 'Mai 9h hop huy nhe'],
			['unaccented passive cancellation', 'Mai 9h hop bi huy roi'],
			['Vietnamese off/cancelled meeting nghi nhe', 'Mai 9h họp nghỉ nhé'],
			['cross-clause accented huy after meeting', 'Mai 9h họp nhé, à thôi hủy nha'],
			['cross-clause accented huy before time', 'Họp bị hủy, mai 9h khỏi đến'],
			['cross-clause English cancelled after meeting', 'Tomorrow 9am meeting, cancelled'],
			['cross-clause English postponed after meeting', 'Tomorrow 9am meeting, postponed'],
			['cross-clause English cancelled before time', "Meeting cancelled, don't come tomorrow 9am"],
			['cross-clause accented hoan after meeting', 'Mai 9h họp nhé, hoãn rồi'],
			['cross-clause accented hoan before time', 'Họp bị hoãn, mai 9h khỏi đến'],
			['cross-clause accented nghi after meeting', 'Mai 9h họp nhé, à thôi nghỉ nha'],
			['cross-clause unaccented huy after meeting', 'Mai 9h hop nhe, a thoi huy nha'],
			['cross-clause unaccented passive huy before time', 'Hop bi huy, mai 9h khoi den'],
			['cross-clause unaccented huy after comma-separated person word', 'Mai 9h hop voi anh, huy nha'],
			['temporal clause before khong hop clause', 'Mai 9h, không họp nhé'],
			['khong hop clause before temporal clause', 'Không họp nhé, mai 9h']
		])('returns null for %s', (_label, text) => {
			expect(detectCalendarIntentInText(text, [], anchor)).toBeNull();
		});

		it('only inspects messages shorter than 1024 characters', () => {
			const prefix = 'Mai 9h họp ';
			const atLimit = `${prefix}${'a'.repeat(1024 - prefix.length)}`;
			const overLimit = `${prefix}${'a'.repeat(1025 - prefix.length)}`;
			const belowLimit = `${prefix}${'a'.repeat(1023 - prefix.length)}`;

			expect(atLimit.length).toBe(1024);
			expect(overLimit.length).toBe(1025);
			expect(belowLimit.length).toBe(1023);

			expect(detectCalendarIntentInText(atLimit, [], anchor)).toBeNull();
			expect(detectCalendarIntentInText(overLimit, [], anchor)).toBeNull();
			expect(detectCalendarIntentInText(belowLimit, [], anchor)).toMatchObject({
				start: localTs(2026, 12, 22, 9, 0)
			});
		});
	});

	describe('date+time pairing, accented Vietnamese periods, and strong-signal scoring', () => {
		const anchor = anchor20261221_1000();

		it('pairs non-adjacent and shared-period dates with times instead of falling back to today', () => {
			expect(detectCalendarIntentInText('Mai mình họp lúc 14h', [], anchor)).toMatchObject({
				title: 'Mình họp',
				start: localTs(2026, 12, 22, 14, 0)
			});

			expect(detectCalendarIntentInText('3h chiều mai họp', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 22, 15, 0)
			});

			expect(detectCalendarIntentInText('9h sáng thứ 6 họp', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 25, 9, 0)
			});

			expect(detectCalendarIntentInText('8h tối mai đi ăn', [], anchor)).toMatchObject({
				title: 'Đi ăn',
				start: localTs(2026, 12, 22, 20, 0)
			});

			expect(detectCalendarIntentInText('Tomorrow morning 9am standup', [], anchor)).toMatchObject({
				title: 'Standup',
				start: localTs(2026, 12, 22, 9, 0)
			});
		});

		it('checks accented Vietnamese period words rather than folded homographs', () => {
			// "tôi" (pronoun) must NOT be treated as "tối" (evening)
			expect(detectCalendarIntentInText('Mai 8h tôi qua đón', [], anchor)).toMatchObject({
				title: 'Tôi qua đón',
				start: localTs(2026, 12, 22, 8, 0)
			});

			// "tối" (evening) IS 20:00
			expect(detectCalendarIntentInText('Mai 8h tối qua đón', [], anchor)).toMatchObject({
				title: 'Qua đón',
				start: localTs(2026, 12, 22, 20, 0)
			});

			// "sang" (verb in accented Vietnamese) must NOT be treated as "sáng" (morning)
			expect(detectCalendarIntentInText('Mai 3h sang phòng anh họp', [], anchor)).toMatchObject({
				title: 'Sang phòng anh họp',
				start: localTs(2026, 12, 22, 15, 0)
			});

			// "đem", "tới", and "âm" must NOT act as "đêm", "tối", or "am"
			expect(detectCalendarIntentInText('Mai 8h đem tài liệu họp', [], anchor)).toMatchObject({
				title: 'Đem tài liệu họp',
				start: localTs(2026, 12, 22, 8, 0)
			});
			expect(detectCalendarIntentInText('Mai 8h tới công ty họp', [], anchor)).toMatchObject({
				title: 'Tới công ty họp',
				start: localTs(2026, 12, 22, 8, 0)
			});
			expect(detectCalendarIntentInText('Mai 3h âm thanh test', [], anchor)).toMatchObject({
				title: 'Âm thanh test',
				start: localTs(2026, 12, 22, 15, 0)
			});
		});

		it('accepts strong scheduling signals alongside fractions or valid g-times', () => {
			expect(detectCalendarIntentInText('Sáng mai họp nhé', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Họp lúc 14h về 2/3 kế hoạch', [], anchor)).toMatchObject({
				start: localTs(2026, 12, 21, 14, 0)
			});

			expect(detectCalendarIntentInText('Mai 5g họp', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 22, 17, 0)
			});

			expect(detectCalendarIntentInText('Lúc 5g họp', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 21, 17, 0)
			});

			expect(detectCalendarIntentInText('Tối nay nhắc tôi nhé', [], anchor)).toMatchObject({
				title: 'Nhắc tôi',
				start: localTs(2026, 12, 21, 19, 0)
			});

			const moiThuAccented = detectCalendarIntentInText('Mai 9h họp kiểm tra mọi thứ', [], anchor);
			expect(moiThuAccented).toMatchObject({
				title: 'Họp kiểm tra mọi thứ',
				start: localTs(2026, 12, 22, 9, 0)
			});
			expect(moiThuAccented?.repeat).toBeUndefined();

			const moiThuUnaccented = detectCalendarIntentInText('Mai 9h hop kiem tra moi thu', [], anchor);
			expect(moiThuUnaccented?.start).toBe(localTs(2026, 12, 22, 9, 0));
			expect(moiThuUnaccented?.repeat).toBeUndefined();

			expect(detectCalendarIntentInText('Họp mỗi thứ 6 lúc 14h', [], anchor)).toMatchObject({
				start: localTs(2026, 12, 25, 14, 0),
				repeat: 2
			});

			expect(detectCalendarIntentInText('Mai 5h-6h sáng bay', [], anchor)).toMatchObject({
				title: 'Bay',
				start: localTs(2026, 12, 22, 5, 0),
				end: localTs(2026, 12, 22, 6, 0)
			});

			expect(detectCalendarIntentInText('Tomorrow 5-6am flight', [], anchor)).toMatchObject({
				title: 'Flight',
				start: localTs(2026, 12, 22, 5, 0),
				end: localTs(2026, 12, 22, 6, 0)
			});

			expect(detectCalendarIntentInText('8 rưỡi tối mai họp', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 22, 20, 30)
			});

			expect(detectCalendarIntentInText('Mai 8 rưỡi họp', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 22, 8, 30)
			});

			expect(detectCalendarIntentInText('Mai 5 rưỡi - 6 rưỡi sáng bay', [], anchor)).toMatchObject({
				title: 'Bay',
				start: localTs(2026, 12, 22, 5, 30),
				end: localTs(2026, 12, 22, 6, 30)
			});

			expect(detectCalendarIntentInText('Mai 11-12pm lunch', [], anchor)).toMatchObject({
				title: 'Lunch',
				start: localTs(2026, 12, 22, 11, 0),
				end: localTs(2026, 12, 22, 12, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h họp với Huy', [], anchor)).toMatchObject({
				title: 'Họp với Huy',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h hop voi Huy', [], anchor)).toMatchObject({
				title: 'Hop voi Huy',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h họp không?', [], anchor)).toMatchObject({
				title: 'Họp không?',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h họp nghĩ giải pháp', [], anchor)).toMatchObject({
				title: 'Họp nghĩ giải pháp',
				start: localTs(2026, 12, 22, 9, 0)
			});

			// Clause-scoped cancellation & person-name / break-phrase guards
			expect(detectCalendarIntentInText('mai 9h hop voi huy nhe', [], anchor)).toMatchObject({
				title: 'Hop voi huy',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h họp nhé, không gặp được thì nhắn mình', [], anchor)).toMatchObject({
				title: 'Họp nhé không gặp được thì nhắn mình',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h họp nhé không gặp được thì nhắn mình', [], anchor)).toMatchObject({
				title: 'Họp nhé không gặp được thì nhắn mình',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h họp xong nghỉ trưa', [], anchor)).toMatchObject({
				title: 'Họp xong nghỉ trưa',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h hop voi anh huy nha', [], anchor)).toMatchObject({
				title: 'Hop voi anh huy',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h hop voi nha huy nhe', [], anchor)).toMatchObject({
				title: 'Hop voi nha huy',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h họp nhé, không cần chuẩn bị slide', [], anchor)).toMatchObject({
				title: 'Họp nhé không cần chuẩn bị slide',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h gap huy nhe', [], anchor)).toMatchObject({
				title: 'Gap huy',
				start: localTs(2026, 12, 22, 9, 0)
			});

			expect(detectCalendarIntentInText('Mai 9h hop voi huy di an', [], anchor)).toMatchObject({
				title: 'Hop voi huy di an',
				start: localTs(2026, 12, 22, 9, 0)
			});
		});
	});

	describe('excluded UTF-16 spans and URL masking', () => {
		const anchor = anchor20261221_1000();

		it('rejects detection when temporal text is inside an excluded code block span', () => {
			const text = '```Mai 9h họp nhé```';
			expect(detectCalendarIntentInText(text, [[0, text.length]], anchor)).toBeNull();
		});

		it('never leaks excluded code/mention/link spans into cal.title', () => {
			const text = 'Mai 9h họp secret_token_xyz https://example.com/9am nhé';
			const secretStart = 'Mai 9h họp '.length;
			const secretEnd = secretStart + 'secret_token_xyz'.length;
			const cal = detectCalendarIntentInText(text, [[secretStart, secretEnd]], anchor);
			expect(cal).not.toBeNull();
			expect(cal?.title).toBe('Họp');
			expect(cal?.title).not.toContain('secret_token_xyz');
			expect(cal?.title).not.toContain('https://');
		});

		it('masks mentions, hashtags, and custom emojis cleanly', () => {
			const text = '@alice Mai 9h họp #general :party:';
			const mentionSpan: [number, number] = [0, '@alice'.length];
			const hashStart = text.indexOf('#general');
			const emojiStart = text.indexOf(':party:');
			const cal = detectCalendarIntentInText(
				text,
				[mentionSpan, [hashStart, hashStart + '#general'.length], [emojiStart, emojiStart + ':party:'.length]],
				anchor
			);
			expect(cal?.title).toBe('Họp');
		});
	});

	describe('EN and VI date formats, rollover, and recurrence', () => {
		const anchor = anchor20261221_1000();

		it('parses ISO, VI long, dash, and EN month formats', () => {
			const iso = detectCalendarIntentInText('2026-12-28 10:30am product review', [], anchor);
			expect(iso).toMatchObject({ title: 'Product review', start: localTs(2026, 12, 28, 10, 30) });

			const viLong = detectCalendarIntentInText('Ngày 26 tháng 12 năm 2026 lúc 15h30 họp tổng kết', [], anchor);
			expect(viLong).toMatchObject({ title: 'Họp tổng kết', start: localTs(2026, 12, 26, 15, 30) });

			const viDash = detectCalendarIntentInText('ngày 24-12 9h họp nhóm', [], anchor);
			expect(viDash).toMatchObject({ title: 'Họp nhóm', start: localTs(2026, 12, 24, 9, 0) });

			const enMonthFirst = detectCalendarIntentInText('Dec 25 2pm Christmas party', [], anchor);
			expect(enMonthFirst).toMatchObject({ title: 'Christmas party', start: localTs(2026, 12, 25, 14, 0) });

			const enDayFirst = detectCalendarIntentInText('5 Jan 9:00am kickoff meeting', [], anchor);
			expect(enDayFirst).toMatchObject({ title: 'Kickoff meeting', start: localTs(2027, 1, 5, 9, 0) });
		});

		it('guards English "May" vs Vietnamese "mấy" and handles recurrence rules', () => {
			expect(detectCalendarIntentInText('25 mấy 2027 9:30am họp', [], anchor)).toBeNull();
			expect(detectCalendarIntentInText('25 May 2027 9:30am meeting', [], anchor)).toMatchObject({
				title: 'Meeting',
				start: localTs(2027, 5, 25, 9, 30)
			});

			const monthly = detectCalendarIntentInText('2026-12-24 9am sync monthly', [], anchor);
			expect(monthly?.repeat).toBe(4);

			const annually = detectCalendarIntentInText('2026-12-24 9am sinh nhat hang nam', [], anchor);
			expect(annually?.repeat).toBe(5);

			const daily = detectCalendarIntentInText('Mỗi ngày 11h họp standup', [], anchor);
			expect(daily?.repeat).toBeUndefined();

			const weekday = detectCalendarIntentInText('Every weekday 11am standup', [], anchor);
			expect(weekday?.repeat).toBe(6);

			const weekendSat = detectCalendarIntentInText('2026-12-26 9am standup every weekday', [], anchor);
			expect(weekendSat?.repeat).toBeUndefined();

			// Both "hàng" and "hằng" spellings are supported
			expect(detectCalendarIntentInText('T6 9h30 họp hằng tuần', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 25, 9, 30),
				repeat: 2
			});

			expect(detectCalendarIntentInText('2026-12-24 9am họp hằng tháng', [], anchor)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 24, 9, 0),
				repeat: 4
			});

			expect(detectCalendarIntentInText('2026-12-24 9am sinh nhật hằng năm', [], anchor)).toMatchObject({
				title: 'Sinh nhật',
				start: localTs(2026, 12, 24, 9, 0),
				repeat: 5
			});

			expect(detectCalendarIntentInText('Họp hằng thứ 6 lúc 14h', [], anchor)).toMatchObject({
				start: localTs(2026, 12, 25, 14, 0),
				repeat: 2
			});

			expect(detectCalendarIntentInText('Họp hằng chủ nhật lúc 9h', [], anchor)).toMatchObject({
				start: localTs(2026, 12, 27, 9, 0),
				repeat: 2
			});

			const hangNgay = detectCalendarIntentInText('Hằng ngày 11h họp standup', [], anchor);
			expect(hangNgay).toMatchObject({
				start: localTs(2026, 12, 21, 11, 0)
			});
			expect(hangNgay?.repeat).toBeUndefined();
		});

		it('supports Vietnamese HHh rưỡi and context-gated HHr', () => {
			const ruoi = detectCalendarIntentInText('Mai 9h rưỡi họp nhóm', [], anchor);
			expect(ruoi?.start).toBe(localTs(2026, 12, 22, 9, 30));

			const ctxR = detectCalendarIntentInText('Mai 9r họp nhóm', [], anchor);
			expect(ctxR?.start).toBe(localTs(2026, 12, 22, 9, 30));

			const bareR = detectCalendarIntentInText('Bán kính 9r hợp lý', [], anchor);
			expect(bareR).toBeNull();
		});
	});

	describe('title sanitization and UTF-16 surrogate pair offsets', () => {
		const anchor = anchor20261221_1000();

		it('strips forbidden chars, capitalizes first alpha char, and preserves UTF-16 s/e offsets', () => {
			const text = '😀 Mai 9h sáng "họp" team/A,B <urgent>';
			const cal = detectCalendarIntentInText(text, [], anchor);
			expect(cal).not.toBeNull();
			expect(cal?.title).toBe('😀 Họp team A B urgent');
			expect(text.slice(cal?.s, cal?.e)).toBe('Mai 9h sáng');
		});

		it('caps sanitized title at 80 chars on word boundary when >= 20 chars remain', () => {
			const longInput = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho';
			const sanitized = sanitizeCalendarEventTitle(longInput);
			expect(Array.from(sanitized).length).toBeLessThanOrEqual(80);
			expect(sanitized.startsWith('Alpha beta')).toBe(true);
			expect(sanitized.endsWith(' ')).toBe(false);
		});
	});

	describe('metadata normalization, lenient parsing, and validation bounds', () => {
		it('normalizes millisecond timestamps and parses numeric strings leniently', () => {
			expect(normalizeCalendarUnixSeconds(1_798_000_000_000)).toBe(1_798_000_000);
			expect(normalizeCalendarUnixSeconds('1798000000000')).toBe(1_798_000_000);
			expect(normalizeCalendarUnixSeconds(0)).toBe(0);
			expect(normalizeCalendarUnixSeconds(-5)).toBe(0);

			const parsed = parseCalendarEventMetadata({
				title: 'Họp',
				start: '1766368800',
				end: '1766372400',
				repeat: '2',
				s: '0',
				e: 6
			});
			expect(parsed).toEqual({
				title: 'Họp',
				start: 1_766_368_800,
				end: 1_766_372_400,
				repeat: 2,
				s: 0,
				e: 6
			});

			const overflowRepeat = parseCalendarEventMetadata({
				title: 'Ok',
				start: 1_798_000_000,
				repeat: 999_999_999_999
			});
			expect(overflowRepeat).toEqual({ title: 'Ok', start: 1_798_000_000 });
		});

		it('enforces title length, BiDi/control chars, and timestamp/duration bounds', () => {
			expect(isValidCalendarEventMetadata({ title: 'Sprint', start: 1_798_000_000_000, end: 1_798_003_600_000 })).toBe(true);
			expect(isValidCalendarEventMetadata({ title: '   ', start: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'a'.repeat(121), start: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'Sync\u202Eevil', start: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'Sync\u061C', start: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'Sync\u200F', start: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'Sync\u2066', start: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'Ctrl\u0007', start: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'Zero', start: 0 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'TooLate', start: 4_102_444_801 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'EndEqual', start: 1_798_000_000, end: 1_798_000_000 })).toBe(false);
			expect(isValidCalendarEventMetadata({ title: 'EndTooLong', start: 1_798_000_000, end: 1_798_000_000 + 366 * 86_400 + 1 })).toBe(false);

			expect(getCalendarEventEffectiveEnd({ title: 'DefaultEnd', start: 1_798_000_000 })).toBe(1_798_003_600);
			expect(getCalendarEventEffectiveEnd({ title: 'ExplicitEnd', start: 1_798_000_000, end: 1_798_005_400 })).toBe(1_798_005_400);
		});
	});

	describe('formatting and display helpers', () => {
		it('formats calendar button time, reminder datetime, repeat keys, and titles', () => {
			const nowMs = new Date(2026, 11, 21, 10, 0, 0, 0).getTime();
			const labels = { today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday' };
			const viLabels = { today: 'Hôm nay', tomorrow: 'Ngày mai', yesterday: 'Hôm qua' };

			expect(formatCalendarButtonTime(localTs(2026, 12, 21, 20, 0), labels, 'en', nowMs)).toBe('20:00 Today');
			expect(formatCalendarButtonTime(localTs(2026, 12, 22, 9, 0), labels, 'en', nowMs)).toBe('09:00 Tomorrow');
			expect(formatCalendarButtonTime(localTs(2026, 12, 25, 14, 0), viLabels, 'vi', nowMs)).toBe('14:00 25/12');
			expect(formatCalendarButtonTime(localTs(2026, 12, 25, 14, 0), labels, 'en', nowMs)).toBe('14:00 Dec 25');

			expect(formatReminderDateTime(localTs(2026, 12, 22, 9, 0), localTs(2026, 12, 22, 10, 30), labels, 'en', nowMs)).toBe(
				'Tomorrow, 09:00 – 10:30'
			);
			expect(formatReminderDateTime(localTs(2026, 12, 25, 14, 0), undefined, viLabels, 'vi', nowMs)).toBe('25/12/2026, 14:00');

			expect(getReminderRepeatKey(2)).toBe('calendarEvent.repeat.weekly');
			expect(getReminderRepeatKey(3)).toBe('calendarEvent.repeat.biweekly');
			expect(getReminderRepeatKey(4)).toBe('calendarEvent.repeat.monthly');
			expect(getReminderRepeatKey(5)).toBe('calendarEvent.repeat.annually');
			expect(getReminderRepeatKey(6)).toBe('calendarEvent.repeat.everyWeekday');
			expect(getReminderRepeatKey(1)).toBeNull();
			expect(getReminderRepeatKey(undefined)).toBeNull();

			expect(displayCalendarTitle('Event', 'Sự kiện')).toBe('Sự kiện');
			expect(displayCalendarTitle('  Sprint\u202E  review ', 'Event')).toBe('Sprint review');
		});
	});

	describe('F-385 bugs and Thứ 6 này title regression', () => {
		const fri2137 = new Date(2026, 11, 25, 21, 37, 0, 0);
		const fri0800 = new Date(2026, 11, 25, 8, 0, 0, 0);
		const mon1000 = anchor20261221_1000();

		it('strips standalone này from weekday dates like Thứ 6 này 15h demo cho khách', () => {
			expect(detectCalendarIntentInText('Thứ 6 này 15h demo cho khách', [], mon1000)).toMatchObject({
				title: 'Demo cho khách',
				start: localTs(2026, 12, 25, 15, 0)
			});
			expect(detectCalendarIntentInText('T6 này 15h demo cho khách', [], mon1000)).toMatchObject({
				title: 'Demo cho khách',
				start: localTs(2026, 12, 25, 15, 0)
			});
			expect(detectCalendarIntentInText('Thứ sáu này 15h demo cho khách', [], mon1000)).toMatchObject({
				title: 'Demo cho khách',
				start: localTs(2026, 12, 25, 15, 0)
			});
			expect(detectCalendarIntentInText('Chủ nhật này 15h họp', [], mon1000)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 27, 15, 0)
			});
		});

		it('does not steal sau 9h from tuần sau / tháng sau / hôm sau / thứ sáu', () => {
			expect(detectCalendarIntentInText('Thứ 2 tuần sau 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 28, 9, 0)
			});
			expect(detectCalendarIntentInText('Thứ hai tuần sau 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 28, 9, 0)
			});

			for (const anchor of [fri2137, fri0800]) {
				for (const unresolved of ['Tuần sau 9h họp', 'tháng sau 9h họp', 'hôm sau 9h họp']) {
					expect(detectCalendarIntentInText(unresolved, [], anchor)).toBeNull();
				}
			}

			expect(detectCalendarIntentInText('Nhắc tôi sau 15 phút họp', [], fri2137)).toMatchObject({
				title: 'Nhắc tôi họp',
				start: Math.floor(fri2137.getTime() / 1000) + 15 * 60
			});
		});

		it('recognizes spelled-out Vietnamese weekdays (thứ hai..thứ bảy/bẩy) and guards homographs', () => {
			expect(detectCalendarIntentInText('Thứ hai 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 28, 9, 0)
			});
			expect(detectCalendarIntentInText('Thứ ba 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 29, 9, 0)
			});
			expect(detectCalendarIntentInText('Thứ tư 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 30, 9, 0)
			});
			expect(detectCalendarIntentInText('Thứ năm 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 31, 9, 0)
			});
			expect(detectCalendarIntentInText('Thứ sáu 9h họp giao ban', [], mon1000)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 25, 9, 0)
			});
			expect(detectCalendarIntentInText('Thứ bảy 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 26, 9, 0)
			});
			expect(detectCalendarIntentInText('Thứ bẩy 9h họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 26, 9, 0)
			});
			expect(detectCalendarIntentInText('Thu hai 9h hop giao ban', [], fri2137)).toMatchObject({
				title: 'Hop giao ban',
				start: localTs(2026, 12, 28, 9, 0)
			});
			expect(detectCalendarIntentInText('Mỗi thứ hai 9h họp giao ban', [], fri2137)).toMatchObject({
				start: localTs(2026, 12, 28, 9, 0),
				repeat: 2
			});

			expect(detectCalendarIntentInText('Thử hai lần lúc 9h', [], fri2137)).toBeNull();
			expect(detectCalendarIntentInText('Doanh thu hai tỷ lúc 9h', [], fri2137)).toBeNull();
		});

		it('supports Vietnamese kém time subtraction and guards kèm homograph', () => {
			expect(detectCalendarIntentInText('Mai 9h kém 15 họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 26, 8, 45)
			});
			expect(detectCalendarIntentInText('Mai 9 giờ kém 15 phút họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 26, 8, 45)
			});
			expect(detectCalendarIntentInText('Mai 7h kém 15 họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 26, 6, 45)
			});
			expect(detectCalendarIntentInText('Mai 1h kém 15 họp giao ban', [], fri2137)).toMatchObject({
				title: 'Họp giao ban',
				start: localTs(2026, 12, 26, 12, 45)
			});
			expect(detectCalendarIntentInText('Mai 1h kém 15 sáng họp', [], fri2137)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 26, 0, 45)
			});
			expect(detectCalendarIntentInText('Mai 9h kém 15 tối họp', [], fri2137)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 26, 20, 45)
			});
			expect(detectCalendarIntentInText('Mai 12h kém 15 trưa họp', [], fri2137)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 26, 11, 45)
			});
			expect(detectCalendarIntentInText('12h kém 15 đêm nay họp', [], fri2137)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 25, 23, 45)
			});
			expect(detectCalendarIntentInText('Mai 8h - 9h kém 15 họp', [], fri2137)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 26, 8, 0),
				end: localTs(2026, 12, 26, 8, 45)
			});
			expect(detectCalendarIntentInText('Mai 9h kém 15 - 10h họp', [], fri2137)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 26, 8, 45),
				end: localTs(2026, 12, 26, 10, 0)
			});
			expect(detectCalendarIntentInText('Mai 2h kém 15 - 4h chiều họp', [], fri2137)).toMatchObject({
				title: 'Họp',
				start: localTs(2026, 12, 26, 13, 45),
				end: localTs(2026, 12, 26, 16, 0)
			});
			expect(detectCalendarIntentInText('Mai 9h kèm 15 slide họp', [], fri2137)).toMatchObject({
				title: 'Kèm 15 slide họp',
				start: localTs(2026, 12, 26, 9, 0)
			});
			expect(detectCalendarIntentInText('Mai 8h - 10h kèm 15 slide họp', [], fri2137)).toMatchObject({
				title: 'Kèm 15 slide họp',
				start: localTs(2026, 12, 26, 8, 0),
				end: localTs(2026, 12, 26, 10, 0)
			});
		});

		it('handles PR #14517 regressions: trailing next week, unaccented weekdays/relatives, and Vietnamese ordinals', () => {
			expect(detectCalendarIntentInText('15h họp nhé, tuần sau em đi công tác', [], mon1000)).toMatchObject({
				start: localTs(2026, 12, 21, 15, 0)
			});
			expect(detectCalendarIntentInText('3pm meeting to plan next week', [], mon1000)).toMatchObject({
				start: localTs(2026, 12, 21, 15, 0)
			});
			expect(detectCalendarIntentInText('Tuần sau em đi công tác, 15h họp nhé', [], mon1000)).toMatchObject({
				start: localTs(2026, 12, 21, 15, 0)
			});
			for (const anchor of [fri2137, fri0800]) {
				for (const unresolved of ['Tuần sau lúc 9h họp', 'Next week 3pm meeting', 'Next week at 3pm meeting']) {
					expect(detectCalendarIntentInText(unresolved, [], anchor)).toBeNull();
				}
			}

			expect(detectCalendarIntentInText('Thu 6 15h họp cho khách', [], mon1000)).toMatchObject({
				start: localTs(2026, 12, 25, 15, 0)
			});
			expect(detectCalendarIntentInText('Chu nhat 15h họp cho khách', [], mon1000)).toMatchObject({
				start: localTs(2026, 12, 27, 15, 0)
			});

			expect(detectCalendarIntentInText('Nhac toi sau 15 phut hop', [], fri2137)).toMatchObject({
				start: Math.floor(fri2137.getTime() / 1000) + 15 * 60
			});
			expect(detectCalendarIntentInText('Goi tat ca sau 15 phut hop', [], fri2137)).toMatchObject({
				start: Math.floor(fri2137.getTime() / 1000) + 15 * 60
			});
			expect(detectCalendarIntentInText('Nhac toi sau 2h nua hop', [], fri2137)).toMatchObject({
				start: Math.floor(fri2137.getTime() / 1000) + 2 * 3600
			});
			expect(detectCalendarIntentInText('Nhac toi sau 2 ngay 9h hop', [], mon1000)).toMatchObject({
				start: localTs(2026, 12, 23, 9, 0)
			});

			expect(detectCalendarIntentInText('Vấn đề thứ ba: lỗi xảy ra 14:30', [], mon1000)).toBeNull();
			expect(detectCalendarIntentInText('Thứ hai là lỗi hệ thống 14:30', [], mon1000)).toBeNull();
			expect(detectCalendarIntentInText('Họp buổi thứ tư 14h', [], mon1000)).toMatchObject({
				start: localTs(2026, 12, 21, 14, 0)
			});
			for (const ordinalToday of ['Họp lần thứ hai lúc 9h', 'Họp buổi thứ hai lúc 9h', 'Bước thứ tư: họp lúc 9h', 'Thứ hai là họp lúc 9h']) {
				expect(detectCalendarIntentInText(ordinalToday, [], fri0800)).toMatchObject({
					start: localTs(2026, 12, 25, 9, 0)
				});
			}
			for (const realWeekday of ['Buổi sáng thứ hai 9h họp', 'Gặp Lan thứ hai 9h họp']) {
				expect(detectCalendarIntentInText(realWeekday, [], fri2137)).toMatchObject({
					start: localTs(2026, 12, 28, 9, 0)
				});
			}
		});
	});
});
