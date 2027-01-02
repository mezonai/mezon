import type { ApiMessageMention } from 'mezon-js';
import { safeJSONParse } from 'mezon-js';
import type { IBankTransferOnMessage, IMessageSendPayload } from '../types';

export type VietQrServiceCode = 'QRIBFTTA' | 'QRIBFTTC';

export interface VietnamBankEntry {
	bin: string;
	code: string;
	shortName: string;
	aliases: readonly string[];
	requiresBankContextForShortAlias?: boolean;
}

const NAPAS_GUID = 'A000000727';
const CURRENCY_VND = '704';
const COUNTRY_VN = 'VN';
const MAX_ACCOUNT_LENGTH = 19;
const MAX_AMOUNT_LENGTH = 13;
const MAX_INSPECTABLE_UTF8_BYTES = 1200;
const ACCOUNT_LABEL_WINDOW = 40;

export const VIETNAM_BANKS: readonly VietnamBankEntry[] = [
	{
		bin: '970436',
		code: 'VCB',
		shortName: 'Vietcombank',
		aliases: ['vcb', 'vietcombank', 'vcbdigibank', 'vcb digibank', 'ngoai thuong']
	},
	{
		bin: '970407',
		code: 'TCB',
		shortName: 'Techcombank',
		aliases: ['tcb', 'techcombank', 'techcom', 'ky thuong']
	},
	{
		bin: '970422',
		code: 'MB',
		shortName: 'MB Bank',
		aliases: ['mb', 'mbbank', 'mb bank', 'quan doi']
	},
	{
		bin: '970418',
		code: 'BIDV',
		shortName: 'BIDV',
		aliases: ['bidv', 'bidvsmartbanking', 'dau tu va phat trien']
	},
	{
		bin: '970415',
		code: 'ICB',
		shortName: 'VietinBank',
		aliases: ['vietinbank', 'vietin', 'icb', 'vietinbankipay', 'vietinbank ipay', 'cong thuong']
	},
	{
		bin: '970416',
		code: 'ACB',
		shortName: 'ACB',
		aliases: ['acb', 'acbone', 'acb one', 'a chau']
	},
	{
		bin: '970432',
		code: 'VPB',
		shortName: 'VPBank',
		aliases: ['vpbank', 'vpb', 'vp bank', 'vpbankneo', 'vpbank neo', 'viet nam thinh vuong']
	},
	{
		bin: '970423',
		code: 'TPB',
		shortName: 'TPBank',
		aliases: ['tpbank', 'tpb', 'tp bank', 'tien phong']
	},
	{
		bin: '970405',
		code: 'VBA',
		shortName: 'Agribank',
		aliases: ['agribank', 'agri', 'vba', 'nong nghiep']
	},
	{
		bin: '970403',
		code: 'STB',
		shortName: 'Sacombank',
		aliases: ['sacombank', 'sacom', 'stb', 'sacombankpay']
	},
	{
		bin: '970441',
		code: 'VIB',
		shortName: 'VIB',
		aliases: ['vib', 'myvib', 'myvib2']
	},
	{
		bin: '970437',
		code: 'HDB',
		shortName: 'HDBank',
		aliases: ['hdbank', 'hdb', 'hd bank']
	},
	{
		bin: '970443',
		code: 'SHB',
		shortName: 'SHB',
		aliases: ['shb', 'shbmobile', 'sai gon ha noi']
	},
	{
		bin: '970448',
		code: 'OCB',
		shortName: 'OCB',
		aliases: ['ocb', 'ocbomni', 'ocb omni', 'phuong dong']
	},
	{
		bin: '970426',
		code: 'MSB',
		shortName: 'MSB',
		aliases: ['msb', 'maritimebank', 'maritime bank', 'hang hai']
	},
	{
		bin: '970440',
		code: 'SEAB',
		shortName: 'SeABank',
		aliases: ['seabank', 'seab', 'sea bank']
	},
	{
		bin: '970431',
		code: 'EIB',
		shortName: 'Eximbank',
		aliases: ['eximbank', 'exim', 'eib']
	},
	{
		bin: '970449',
		code: 'LPB',
		shortName: 'LPBank',
		aliases: ['lpbank', 'lpb', 'lienvietpostbank', 'lienviet', 'lien viet']
	},
	{
		bin: '970428',
		code: 'NAB',
		shortName: 'Nam A Bank',
		aliases: ['namabank', 'nam a bank', 'nab']
	},
	{
		bin: '970425',
		code: 'ABB',
		shortName: 'ABBank',
		aliases: ['abbank', 'abb', 'an binh']
	},
	{
		bin: '970409',
		code: 'BAB',
		shortName: 'Bac A Bank',
		aliases: ['bacabank', 'bac a bank', 'bab']
	},
	{
		bin: '970454',
		code: 'BVB',
		shortName: 'BVBank',
		aliases: ['bvbank', 'vietcapitalbank', 'ban viet', 'digimi', 'vccb']
	},
	{
		bin: '970452',
		code: 'KLB',
		shortName: 'KienlongBank',
		aliases: ['kienlongbank', 'kienlong', 'klb']
	},
	{
		bin: '970412',
		code: 'PVCB',
		shortName: 'PVcomBank',
		aliases: ['pvcombank', 'pvcom', 'pvcb']
	},
	{
		bin: '970427',
		code: 'VAB',
		shortName: 'VietABank',
		aliases: ['vietabank', 'vieta', 'vab']
	},
	{
		bin: '970433',
		code: 'VB',
		shortName: 'VietBank',
		aliases: ['vietbank', 'viet bank']
	},
	{
		bin: '970438',
		code: 'BVB',
		shortName: 'BaoViet Bank',
		aliases: ['baovietbank', 'baoviet bank']
	},
	{
		bin: '970419',
		code: 'NCB',
		shortName: 'NCB',
		aliases: ['ncb', 'ncb izimobile', 'quoc dan']
	},
	{
		bin: '970430',
		code: 'PGB',
		shortName: 'PGBank',
		aliases: ['pgbank', 'pgb', 'pg bank']
	},
	{
		bin: '970400',
		code: 'SGB',
		shortName: 'SaigonBank',
		aliases: ['saigonbank', 'sgicb', 'sgb']
	},
	{
		bin: '970424',
		code: 'SHBVN',
		shortName: 'Shinhan Bank',
		aliases: ['shinhanbank', 'shinhan bank', 'shinhan', 'shbvn']
	},
	{
		bin: '970457',
		code: 'WVN',
		shortName: 'Woori Bank',
		aliases: ['wooribank', 'woori bank', 'woori', 'wvn']
	},
	{
		bin: '970458',
		code: 'UOB',
		shortName: 'UOB',
		aliases: ['uob', 'uob vietnam']
	},
	{
		bin: '458761',
		code: 'HSBC',
		shortName: 'HSBC',
		aliases: ['hsbc', 'hsbc vietnam']
	},
	{
		bin: '970410',
		code: 'SCVN',
		shortName: 'Standard Chartered',
		aliases: ['standard chartered', 'scvn']
	},
	{
		bin: '546034',
		code: 'CAKE',
		shortName: 'Cake by VPBank',
		aliases: ['cake by vpbank', 'cake bank', 'cake'],
		requiresBankContextForShortAlias: true
	},
	{
		bin: '963388',
		code: 'TIMO',
		shortName: 'Timo',
		aliases: ['timo bank', 'timo plus', 'timo'],
		requiresBankContextForShortAlias: true
	},
	{
		bin: '546035',
		code: 'UBANK',
		shortName: 'Ubank',
		aliases: ['ubank by vpbank', 'ubank']
	}
];

export function getVietnamBankByBin(bin: string): VietnamBankEntry | undefined {
	return VIETNAM_BANKS.find((bank) => bank.bin === bin);
}

interface AliasEntry {
	alias: string;
	tokenCount: number;
	bank: VietnamBankEntry;
}

const BANK_CONTEXT_WORDS = [
	'stk',
	'tk',
	'ngan hang',
	'bank',
	'banking',
	'chuyen khoan',
	'ck',
	'tai khoan',
	'so tai khoan',
	'thu huong',
	'nhan tien',
	'chuyen tien',
	'account number'
];

const BANK_PREPOSITIONS = ['vao', 'qua', 'sang'];
const BANK_OR_PERSON_PREPOSITIONS = ['ve', 'den', 'toi', 'ben'];

const CONTEXT_REQUIRED_ALIASES = new Set([
	'mb',
	'ngoai thuong',
	'ky thuong',
	'quan doi',
	'dau tu va phat trien',
	'cong thuong',
	'a chau',
	'viet nam thinh vuong',
	'tien phong',
	'nong nghiep',
	'sai gon ha noi',
	'phuong dong',
	'hang hai',
	'lien viet',
	'an binh',
	'ban viet',
	'quoc dan'
]);

const PHONE_LABEL_WORDS = ['sdt', 'dt', 'tel', 'phone', 'hotline', 'mobile', 'zalo', 'lien he', 'lh', 'call', 'tong dai', 'cskh', 'fax'];
const EXPLICIT_ACCOUNT_LABELS = ['so tai khoan', 'tai khoan', 'bank account number', 'account number', 'so tk', 'stk', 'tk'];
const ACCOUNT_NUMBER_LABELS = ['so tai khoan', 'account number', 'so tk', 'stk'];
const NON_ACCOUNT_NUMBER_WORDS = ['so du', 'otp', 'ma xac thuc', 'ma xac nhan', 'ma dang nhap', 'ma giao dich', 'ma pin', 'mat khau'];
const MIN_UNLABELED_ACCOUNT_LENGTH = 9;
const HOTLINE_REGEX = /^1[89]00\d{5,6}$/;
const UNLABELED_NUMBER_WORDS = ['so dien thoai', 'dien thoai', 'ma', 'gd', 'don hang', 'hoa don', 'cccd', 'cmnd', 'mst', 'tax'];
const OTHER_NUMBER_LABELS = [...NON_ACCOUNT_NUMBER_WORDS, ...PHONE_LABEL_WORDS, ...UNLABELED_NUMBER_WORDS];
const ORDER_LABELS = ['don', 'order'];
const ORDER_LABEL_BEFORE_REGEX = new RegExp(`(?:#|\\b(?:${ORDER_LABELS.join('|')})(?: so)?)[ :]*$`);
const LABELS_AFTER_NUMBER = OTHER_NUMBER_LABELS.filter((label) => label !== 'ma').join('|');
const OTHER_LABEL_AFTER_REGEX = new RegExp(
	`^[ ,-]*(?:[([] *(?:${LABELS_AFTER_NUMBER}|ma (?:gd|don hang|don|order|hoa don|hd|khach hang|kh|so thue))\\b[^()[\\]\\d\\n]*[)\\]]|(?:${LABELS_AFTER_NUMBER}) *(?:$|[\\n.,;!?]))`
);
const MOBILE_NUMBER_REGEX = /^0[35789]\d{8}$/;
const CLAUSE_BREAK_REGEX = /[\n,;.!?\d]/;
const GENERIC_BANK_WORDS_REGEX = /\b(?:ngan hang|bank)\b/g;
const LETTER_OR_NUMBER_REGEX = /[\p{L}\p{N}]/u;
const CURRENCY_SUFFIXES = ['d', 'đ', 'vnd', 'vnđ', 'dong', 'k', 'tr', 'trieu', 'nghin', 'cu', 'usd', '$', 'eur', 'euro', '€', '₫', '%'];
const UNAMBIGUOUS_CURRENCY_SUFFIXES = ['vnd', 'usd', '$', 'eur', 'euro', '€', '₫'];
const COMPACT_AMOUNT_REGEX = /^\d+(?:d|vnd|dong|k|tr|trieu|nghin|ngan|cu|usd)\d{0,3}$/;
const THOUSANDS_GROUPED_AMOUNT_REGEX = /^[1-9]\d{0,2}(?:\.\d{3})+$/;

const MASKED_MARKDOWN_TYPES = new Set(['pre', 'c', 'code', 'lk', 'lk_yt', 'lk_fb', 'lk_tt', 'link', 'vk', 'lk_ogp']);

const URL_REGEX = /https?:\/\/[^\s<>"]+/gi;
const GROUPED_AMOUNT = '[1-9]\\d{0,2}(?:(?:\\.\\d{3})+(?!\\.?\\d)|(?:,\\d{3})+(?!,?\\d))';
const ATTACHED_MULTIPLIED_AMOUNT = '[1-9]\\d{0,3}(?:[.,]\\d+)?(?:k|cu|ngan|nghin|trieu|tr)';
const SPACED_MULTIPLIED_AMOUNT = '[1-9]\\d{0,2}(?:[.,]\\d+)? (?:nghin|trieu|tr|k(?! ?\\?))';
const WHOLE_AMOUNT = '[1-9]\\d*(?:[.,]\\d+)?(?:dong|d| ?(?:vnd|usd|\\$))';
const ROUND_AMOUNT = '[1-9]\\d*000 d(?!/c\\b)';
const AMOUNT_WITH_CURRENCY = `(?:${ATTACHED_MULTIPLIED_AMOUNT}|${SPACED_MULTIPLIED_AMOUNT}|${WHOLE_AMOUNT}|${ROUND_AMOUNT})\\d{0,3}(?![a-z0-9])`;
const DASHED_DATE = '(?:0?[1-9]|[12]\\d|3[01])-(?:0?[1-9]|1[0-2])(?:-\\d{4})?(?![.-]?\\d)';
const CLOCK_TIME = '\\d{1,2}h(?:\\d{2})?(?![a-z0-9])';
const DATE_OR_TIME = `(?:\\d{1,2}[/:]\\d|${CLOCK_TIME})`;
const ACCOUNT_END = `(?!\\.\\d|[ -]*(?: (?!${DASHED_DATE})|-)(?!${GROUPED_AMOUNT}|${AMOUNT_WITH_CURRENCY}|${DATE_OR_TIME})\\d)`;
const COMPLETE_ACCOUNT = `\\d{10,19}${ACCOUNT_END}`;
const SHORT_OR_TWO_PART_ACCOUNT = `(?:\\d{3,5}[ .-])?\\d{5,9}${ACCOUNT_END}`;
const CLEAR_COMMA_AMOUNT = '[1-9]\\d{0,2}(?:,\\d{3})*,(?:000(?!\\.?\\d|k)|\\d{3}(?:d|dong| ?(?:vnd|usd))\\b)';
const ACCOUNT_GROUP = `(?!${CLEAR_COMMA_AMOUNT})\\d{1,4}`;
const GROUPED_ACCOUNT = `\\d{1,4}(?<separator>[ .-])${ACCOUNT_GROUP}(?:\\k<separator>${ACCOUNT_GROUP}){0,3}${ACCOUNT_END}`;
const ACCOUNT_CANDIDATE_REGEX = new RegExp(
	`(?:^|[^A-Za-z0-9/])(${COMPLETE_ACCOUNT}|${SHORT_OR_TWO_PART_ACCOUNT}|${GROUPED_ACCOUNT})(?![A-Za-z0-9/])`,
	'g'
);
const BANK_ACCOUNT_LINK_REGEX = /^(?:[ \t:]|\b(?:so tai khoan|tai khoan|account number|so tk|stk|tk|ngan hang|bank)\b)*$/;
const BANK_PHRASE_LINK_REGEX = /^(?:[\s:,-]|\b(?:so tai khoan|tai khoan|account number|so tk|stk|tk|ngan hang|bank)\b)*$/;
const ROUND_NUMBER = '[1-9]\\d{2}(?:\\d{0,2}| )000(?!\\d)';
const SHORT_ACCOUNT = `(?!${ROUND_NUMBER})(?:\\d{6,8}|\\d{3,4}[ .-]\\d{3,4})(?![a-z0-9])`;
const SPLIT_ACCOUNT = `(?=(?:\\d[ .-]?){9})(?:\\d{3,5}[ .-]\\d{5,9}|\\d{1,4}([ .-])\\d{1,4}(?:\\1\\d{1,4}){1,3})`;
const LINE_END_AMOUNT = '[1-9]\\d{3,8} d(?:ong)?(?= *(?:$|[\\n.,;!)]))';
const NEXT_ACCOUNT = `(?!${GROUPED_AMOUNT}|${AMOUNT_WITH_CURRENCY}|${LINE_END_AMOUNT})(?:\\d{9}|${SPLIT_ACCOUNT}|${SHORT_ACCOUNT})`;
const buildNextAccountRegex = (separators: string) =>
	new RegExp(`^(?:[${separators}]*|[\\s,:-]*\\b(?:${EXPLICIT_ACCOUNT_LABELS.join('|')})\\b[\\s:-]*)(?=${NEXT_ACCOUNT})`);
const NEXT_ACCOUNT_REGEX = buildNextAccountRegex(' \\t:-');
const NEXT_ACCOUNT_AFTER_BREAK_REGEX = buildNextAccountRegex('\\s:,-');
const SMALL_LAST_GROUP_REGEX = /[ .-](?:0|[1-9]\d{0,2})$/;
const DECIMAL_AFTER_REGEX = /^(?:(?: ?,| \.)\d{1,3}| ?[.,] 000)(?!\d)/;
const SPACED_DECIMAL_AFTER_REGEX = /^ ?[.,] \d{1,2} ?(?:tr|trieu|cu|ty)(?![a-z])/;
const RANGE_AFTER_REGEX = /^ ?[-–~] ?\d{1,4}(?![\d.,])/;
const FOUR_DIGIT_AMOUNT_GROUP_REGEX = /(?:[ .-]\d+){2}[ .-][1-9]\d{3}$/;
const NGAN_AFTER_REGEX = /^ ?ngan(?! ?hang)(?![a-z])/;
const NEXT_GROUP_WITH_DECIMAL_REGEX = /^[ -](\d+)[.,]\d/;
const NUMBER_BEFORE_REGEX = /\d(?:,|[ .-]+)$/;
const WORD_BEFORE_REGEX = /[a-z] *$/;
const DESTINATION_WORD_BEFORE_REGEX = /\b(?:vao|toi|den|sang|qua) *$/;
const YEAR_GROUP_REGEX = /^20[0-3]\d[ .-]/;
const KNOWN_FOUR_GROUP_ACCOUNT_REGEX = /^(?:0\d{3}(?:[ .-]\d{4}){2}[ .-]\d|19\d{2}(?:[ .-]\d{4}){2}[ .-]\d{2})$/;
const MAX_GROUPED_ACCOUNT_LENGTH = 15;
const DAY_OR_HOUR_UNIT_REGEX = /^ (?:(?:thang|thg) ?\d|gio\b)/;
const BANK_MARKERS = '(?:(?:ten|tai) )?(?:ngan hang|nh)(?: (?:nguoi )?(?:thu huong|huong|nhan))?|tmcp|thuong mai co phan';
const BANK_MARKER_BEFORE_REGEX = new RegExp(`\\b(?:${BANK_MARKERS})[\\s:-]*$`);
const BANK_MARKER_AFTER_REGEX = /^ bank\b/;
const HELD_AT_BANK_REGEX = /^ tai $/;
const SOURCE_BANK_BEFORE_REGEX = /\b(?:tu|bang|from)(?: (?:app|ung dung|vi|the|acc|my|so tai khoan|tai khoan|so tk|stk|tk|ngan hang|nh|bank))* +$/;
const DESTINATION_AFTER_REGEX = /^ *(?:sang|qua|den|toi|vao)\b/;
const TRANSFER_DETAILS = '\\d[\\d.,]{0,12}(?: ?[a-z₫]{1,5}\\d{0,3})?|cua(?: [a-z]+){1,4}|chuyen(?: khoan| tien)?|ck|gui|ban';
const DESTINATION_AFTER_DETAILS_REGEX = new RegExp(
	`^(?:[ ,]*(?:(?:${TRANSFER_DETAILS})[ ,]+){0,3}(?:(?:sang|qua|den|toi|vao|ve|to)\\b|[-=]*>|[→➡])| *(?:(?:${TRANSFER_DETAILS}) +){0,3}cho\\b)`
);
const HOLDER_LABELS = 'chu tk|chu tai khoan|chu the|ctk|ho ten|ho va ten|ten|nguoi nhan|nguoi huong|nguoi thu huong|thu huong';
const CLEAR_ACCOUNT_END_REGEX = new RegExp(`^[^\\S\\n]*(?:$|[\\n\\d]|(?:${HOLDER_LABELS})\\b|[.,;:!?)\\]}"'*_…](?!\\d)|[-–—(|] ?[a-z])`);
const HOLDER_NAME_BEFORE_REGEX = new RegExp(`\\b(?:${HOLDER_LABELS})\\b[\\s:-]*[^\\n,;.!?\\d]*$`);
const HOLDER_FIELD_REGEX = new RegExp(`\\b(?:${HOLDER_LABELS})(?: (?:${HOLDER_LABELS}|tai khoan|tk))*\\s*[:-]\\s*[^\\n,;:.!?\\d-]*`, 'g');
const PAIR_LABEL_WORDS_REGEX = new RegExp(
	`\\b(?:${EXPLICIT_ACCOUNT_LABELS.join('|')}|${BANK_MARKERS}|bank|va phat trien nong thon|viet nam)\\b`,
	'g'
);
const LABELED_ALPHANUMERIC_ACCOUNT_REGEX =
	/(?:^|[^A-Za-z0-9])(?:so\s+tai\s+khoan|account\s+number|so\s+tk|stk)\s*[:-]?\s*([A-Za-z0-9]{6,19})(?![A-Za-z0-9])/gi;

const SPACED_DONG_REGEX =
	/((?:(?:^|\D)[1-9]\d{0,8}|000) )(?:đồng|đ)(?= *(?:$|\(|[.,;!)-](?!\p{L})| (?:tiền|nhé|nha|ạ|cho|để|mua)(?!\p{L})))/gimu;

const utf8Encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : undefined;

function utf8Bytes(input: string): Uint8Array {
	if (utf8Encoder) return utf8Encoder.encode(input);
	return Uint8Array.from(Buffer.from(input, 'utf8'));
}

export function foldVietnameseDiacritics(text: string): string {
	return text
		.replace(/đ/g, 'd')
		.replace(/Đ/g, 'D')
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');
}

function clarifyCurrencyWords(text: string): string {
	return text
		.normalize('NFC')
		.replace(SPACED_DONG_REGEX, '$1vnd')
		.replace(/(\d ?)ngàn(?!\p{L})/giu, '$1nghin')
		.replace(/(\d ?)củ(?!\p{L})/giu, '$1trieu');
}

function normalizeAliasText(text: string): string {
	return foldVietnameseDiacritics(text).toLowerCase().trim().split(/\s+/).filter(Boolean).join(' ');
}

const SORTED_ALIAS_ENTRIES: readonly AliasEntry[] = (() => {
	const entries: AliasEntry[] = [];
	for (const bank of VIETNAM_BANKS) {
		for (const rawAlias of bank.aliases) {
			const alias = normalizeAliasText(rawAlias);
			const tokens = alias.split(' ').filter(Boolean);
			if (!tokens.length) continue;
			entries.push({ alias, tokenCount: tokens.length, bank });
		}
	}
	entries.sort((a, b) => (b.tokenCount !== a.tokenCount ? b.tokenCount - a.tokenCount : b.alias.length - a.alias.length));
	return entries;
})();

function nonEmptyField(raw?: string | null): string | undefined {
	const trimmed = raw?.trim();
	if (!trimmed || trimmed === '***') return undefined;
	return trimmed;
}

export function cleanDigitsAmount(raw?: string | null): string | undefined {
	let trimmed = raw?.trim();
	if (!trimmed) return undefined;
	const dotIndex = trimmed.indexOf('.');
	if (dotIndex !== -1) {
		const fractional = trimmed.slice(dotIndex + 1);
		if (/^0*$/.test(fractional)) {
			trimmed = trimmed.slice(0, dotIndex);
		} else {
			return undefined;
		}
	}
	if (!/^\d+$/.test(trimmed) || trimmed.length > MAX_AMOUNT_LENGTH) return undefined;
	const stripped = trimmed.replace(/^0+/, '');
	return stripped.length > 0 ? stripped : undefined;
}

export function buildBankTransferMetadata(input: {
	bin: string;
	acc: string;
	serviceCode?: VietQrServiceCode;
	name?: string | null;
	amount?: string | null;
	note?: string | null;
}): IBankTransferOnMessage | undefined {
	const bin = input.bin.trim();
	const acc = input.acc.trim().replace(/[^A-Za-z0-9]/g, '');
	if (!/^\d{6}$/.test(bin)) return undefined;
	if (acc.length < 1 || acc.length > MAX_ACCOUNT_LENGTH) return undefined;

	const result: IBankTransferOnMessage = { bin, acc };
	if (input.serviceCode === 'QRIBFTTC') {
		result.svc = 'QRIBFTTC';
	}
	const name = nonEmptyField(input.name);
	if (name) result.name = name;
	const am = cleanDigitsAmount(input.amount);
	if (am) result.am = am;
	const tn = nonEmptyField(input.note);
	if (tn) result.tn = tn;
	return result;
}

export function crc16Ccitt(input: string): string {
	let crc = 0xffff;
	const bytes = utf8Bytes(input);
	for (let i = 0; i < bytes.length; i++) {
		crc ^= bytes[i] << 8;
		for (let bit = 0; bit < 8; bit++) {
			crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
		}
	}
	return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(id: string, value: string): string {
	return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

export function generateVietQr({ bin, acc, svc }: Pick<IBankTransferOnMessage, 'bin' | 'acc' | 'svc'>): string {
	const beneficiary = tlv('00', bin) + tlv('01', acc);
	const merchant = tlv('00', NAPAS_GUID) + tlv('01', beneficiary) + tlv('02', svc ?? 'QRIBFTTA');
	const body = `${tlv('00', '01')}${tlv('01', '11')}${tlv('38', merchant)}${tlv('53', CURRENCY_VND)}${tlv('58', COUNTRY_VN)}6304`;
	return body + crc16Ccitt(body);
}

function parseTlv(input: string): Map<string, string> | undefined {
	const result = new Map<string, string>();
	let cursor = 0;
	while (cursor < input.length) {
		if (cursor + 4 > input.length) return undefined;
		const id = input.slice(cursor, cursor + 2);
		const lenStr = input.slice(cursor + 2, cursor + 4);
		if (!/^\d{2}$/.test(id) || !/^\d{2}$/.test(lenStr)) return undefined;
		const length = Number(lenStr);
		if (length <= 0 || cursor + 4 + length > input.length) return undefined;
		result.set(id, input.slice(cursor + 4, cursor + 4 + length));
		cursor += 4 + length;
	}
	return result;
}

export function parseVietQr(raw: string): IBankTransferOnMessage | undefined {
	const trimmed = raw.trim();
	if (trimmed.length < 24 || !trimmed.startsWith('000201')) return undefined;
	const crcTagStart = trimmed.length - 8;
	const crcValueStart = trimmed.length - 4;
	if (trimmed.slice(crcTagStart, crcValueStart) !== '6304') return undefined;

	const crcInput = trimmed.slice(0, crcValueStart);
	const expectedCrc = trimmed.slice(crcValueStart).toUpperCase();
	if (crc16Ccitt(crcInput) !== expectedCrc) return undefined;

	const rootTags = parseTlv(trimmed);
	if (!rootTags || rootTags.get('00') !== '01') return undefined;

	const tag38 = rootTags.get('38');
	if (!tag38) return undefined;
	const napasTags = parseTlv(tag38);
	if (!napasTags || napasTags.get('00')?.toUpperCase() !== NAPAS_GUID) return undefined;

	const beneficiaryRaw = napasTags.get('01');
	if (!beneficiaryRaw) return undefined;
	const beneficiaryTags = parseTlv(beneficiaryRaw);
	if (!beneficiaryTags) return undefined;

	const bin = beneficiaryTags.get('00');
	const accountRaw = beneficiaryTags.get('01');
	if (!bin || !/^\d{6}$/.test(bin) || !accountRaw) return undefined;

	const account = accountRaw.trim();
	if (!account || account.length > MAX_ACCOUNT_LENGTH) return undefined;

	let serviceCode: VietQrServiceCode = 'QRIBFTTA';
	const rawService = napasTags.get('02')?.toUpperCase();
	if (rawService !== undefined) {
		if (rawService === 'QRIBFTTC') {
			serviceCode = 'QRIBFTTC';
		} else if (rawService === 'QRIBFTTA') {
			serviceCode = 'QRIBFTTA';
		} else {
			return undefined;
		}
	}

	let holderName = rootTags.get('59');
	if (!holderName?.trim()) {
		const langTemplate = rootTags.get('64');
		if (langTemplate) {
			holderName = parseTlv(langTemplate)?.get('01');
		}
	}

	let purpose: string | undefined;
	const additionalRaw = rootTags.get('62');
	if (additionalRaw) {
		const p = parseTlv(additionalRaw)?.get('08');
		if (p && p !== '***' && p.trim().length > 0) {
			purpose = p;
		}
	}

	return buildBankTransferMetadata({
		bin,
		acc: account,
		serviceCode,
		name: holderName,
		amount: rootTags.get('54'),
		note: purpose
	});
}

function isAsciiDigitCode(code: number): boolean {
	return code >= 0x30 && code <= 0x39;
}

function isAsciiAlphaNumCode(code: number): boolean {
	return isAsciiDigitCode(code) || (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);
}

function toUpperAsciiCode(code: number): number | undefined {
	if (isAsciiDigitCode(code) || (code >= 0x41 && code <= 0x5a)) return code;
	if (code >= 0x61 && code <= 0x7a) return code - 32;
	return undefined;
}

function isAllowedAccountSeparator(code: number): boolean {
	return code === 0x20 || code === 0x2e || code === 0x2d;
}

export function findAccountUtf16Range(text: string, account: string): { start: number; end: number } | undefined {
	if (!text || !account) return undefined;
	const target = account.toUpperCase();
	const len = text.length;
	if (len < target.length) return undefined;

	for (let i = 0; i < len; i++) {
		if (toUpperAsciiCode(text.charCodeAt(i)) === target.charCodeAt(0)) {
			if (i > 0 && isAsciiAlphaNumCode(text.charCodeAt(i - 1))) continue;
			let tIdx = 1;
			let cursor = i + 1;
			let sepRun = 0;
			while (cursor < len && tIdx < target.length) {
				const c = text.charCodeAt(cursor);
				const upper = toUpperAsciiCode(c);
				if (upper !== undefined && upper === target.charCodeAt(tIdx)) {
					tIdx++;
					cursor++;
					sepRun = 0;
				} else if (isAllowedAccountSeparator(c) && sepRun === 0) {
					sepRun++;
					cursor++;
				} else {
					break;
				}
			}
			if (tIdx === target.length) {
				const nextIsAlphaNum = cursor < len && isAsciiAlphaNumCode(text.charCodeAt(cursor));
				if (!nextIsAlphaNum) {
					return { start: i, end: cursor };
				}
			}
		}
	}
	return undefined;
}

function hasAtLeastSixDigits(text: string): boolean {
	let count = 0;
	for (let i = 0; i < text.length; i++) {
		if (isAsciiDigitCode(text.charCodeAt(i))) {
			count++;
			if (count >= 6) return true;
		}
	}
	return false;
}

function hasSixDigitsOrAccountLabel(text: string): boolean {
	if (hasAtLeastSixDigits(text)) return true;
	return /(?:^|[^A-Za-z0-9])(?:stk|tk)(?![A-Za-z0-9])/i.test(text);
}

export interface ExcludedTextSpan {
	s?: number;
	e?: number;
}

export interface BankTransferDetectOptions {
	markdownList?: Array<{ type?: string; s?: number; e?: number }>;
	excludedSpans?: ExcludedTextSpan[];
}

function maskExcludedSpans(text: string, options?: BankTransferDetectOptions): string {
	const len = text.length;
	const ranges: Array<{ start: number; end: number }> = [];

	for (const item of options?.markdownList ?? []) {
		const type = (item.type ?? '').toLowerCase();
		if (!MASKED_MARKDOWN_TYPES.has(type)) continue;
		const s = typeof item.s === 'number' ? item.s : undefined;
		const e = typeof item.e === 'number' ? item.e : undefined;
		if (s !== undefined && e !== undefined && s >= 0 && e <= len && s < e) {
			ranges.push({ start: s, end: e });
		}
	}

	for (const span of options?.excludedSpans ?? []) {
		const s = typeof span.s === 'number' ? span.s : undefined;
		const e = typeof span.e === 'number' ? span.e : undefined;
		if (s !== undefined && e !== undefined && s >= 0 && e <= len && s < e) {
			ranges.push({ start: s, end: e });
		}
	}

	URL_REGEX.lastIndex = 0;
	let urlMatch: RegExpExecArray | null;
	while ((urlMatch = URL_REGEX.exec(text)) !== null) {
		ranges.push({ start: urlMatch.index, end: urlMatch.index + urlMatch[0].length });
	}

	if (!ranges.length) return text;
	const chars = text.split('');
	for (const r of ranges) {
		const upper = Math.min(chars.length, r.end);
		for (let idx = Math.max(0, r.start); idx < upper; idx++) {
			if (chars[idx] !== '\n') chars[idx] = ' ';
		}
	}
	return chars.join('');
}

function isWordBoundary(text: string, start: number, end: number): boolean {
	if (start > 0 && isAsciiAlphaNumCode(text.charCodeAt(start - 1))) return false;
	if (end < text.length && isAsciiAlphaNumCode(text.charCodeAt(end))) return false;
	return true;
}

function containsWholePhrase(phrase: string, text: string): boolean {
	let searchStart = 0;
	while (searchStart < text.length) {
		const idx = text.indexOf(phrase, searchStart);
		if (idx === -1) return false;
		const end = idx + phrase.length;
		if (isWordBoundary(text, idx, end)) return true;
		searchStart = end;
	}
	return false;
}

function isLikelyMegabyteUnit(folded: string, start: number, end: number): boolean {
	const after = folded.slice(end);
	if (after.startsWith('/s') || after.startsWith('ps')) return true;

	const before = folded.slice(0, start).replace(/[ \t]+$/, '');
	let digitsBefore = 0;
	for (let i = before.length - 1; i >= 0; i--) {
		if (isAsciiDigitCode(before.charCodeAt(i))) {
			digitsBefore++;
			continue;
		}
		const isGroupSeparator = digitsBefore > 0 && isAllowedAccountSeparator(before.charCodeAt(i)) && isAsciiDigitCode(before.charCodeAt(i - 1));
		if (!isGroupSeparator) break;
	}
	return digitsBefore >= 1 && digitsBefore <= 5;
}

function hasAdjacentLongDigits(folded: string, start: number, end: number): boolean {
	let cursor = end;
	while (cursor < folded.length && (folded[cursor] === ' ' || folded[cursor] === ':' || folded[cursor] === '-')) {
		cursor++;
	}
	let afterDigits = 0;
	while (cursor < folded.length && isAsciiDigitCode(folded.charCodeAt(cursor))) {
		afterDigits++;
		cursor++;
	}
	if (afterDigits >= 8) return true;

	cursor = start - 1;
	while (cursor >= 0 && (folded[cursor] === ' ' || folded[cursor] === ':' || folded[cursor] === '-')) {
		cursor--;
	}
	let beforeDigits = 0;
	while (cursor >= 0 && isAsciiDigitCode(folded.charCodeAt(cursor))) {
		beforeDigits++;
		cursor--;
	}
	return beforeDigits >= 8;
}

interface BankMatch {
	bank: VietnamBankEntry;
	start: number;
	end: number;
	isEverydayPhrase: boolean;
}

function isMarkedAsBank(folded: string, start: number, end: number): boolean {
	return BANK_MARKER_BEFORE_REGEX.test(folded.slice(0, start)) || BANK_MARKER_AFTER_REGEX.test(folded.slice(end));
}

function endsWithWord(text: string, words: readonly string[]): boolean {
	return words.some((word) => text.endsWith(word) && isWordBoundary(text, text.length - word.length, text.length));
}

function isClearBankPhrase(folded: string, start: number): boolean {
	const before = folded.slice(0, start);
	return !/[a-z][ :]+$/.test(before) || endsWithWord(before.replace(/[ :]+$/, ''), [...BANK_CONTEXT_WORDS, ...BANK_PREPOSITIONS]);
}

function isPossibleBankPhrase(folded: string, start: number): boolean {
	const before = folded.slice(0, start);
	return !/[a-z] +$/.test(before) || endsWithWord(before.trimEnd(), [...BANK_CONTEXT_WORDS, ...BANK_PREPOSITIONS, ...BANK_OR_PERSON_PREPOSITIONS]);
}

function findBankMatches(folded: string): BankMatch[] {
	const hasBankContext = BANK_CONTEXT_WORDS.some((word) => containsWholePhrase(word, folded));
	const matches: BankMatch[] = [];
	const occupied: Array<{ start: number; end: number }> = [];

	for (const entry of SORTED_ALIAS_ENTRIES) {
		let searchStart = 0;
		while (searchStart < folded.length) {
			const idx = folded.indexOf(entry.alias, searchStart);
			if (idx === -1) break;
			const end = idx + entry.alias.length;
			searchStart = end;

			if (!isWordBoundary(folded, idx, end)) continue;
			if (occupied.some((r) => r.start < end && r.end > idx)) continue;

			if (entry.alias === 'mb' && isLikelyMegabyteUnit(folded, idx, end)) {
				continue;
			}

			const needsBankContext =
				CONTEXT_REQUIRED_ALIASES.has(entry.alias) || (entry.bank.requiresBankContextForShortAlias && entry.tokenCount === 1);
			if (needsBankContext && !hasBankContext && !hasAdjacentLongDigits(folded, idx, end)) {
				continue;
			}

			const isEverydayPhrase = entry.alias !== 'mb' && CONTEXT_REQUIRED_ALIASES.has(entry.alias) && !isMarkedAsBank(folded, idx, end);
			if (isEverydayPhrase && HOLDER_NAME_BEFORE_REGEX.test(folded.slice(0, idx))) {
				continue;
			}

			occupied.push({ start: idx, end });
			matches.push({ bank: entry.bank, start: idx, end, isEverydayPhrase });
		}
	}
	return matches;
}

function isCurrencyAmount(folded: string, end: number, rawSlice: string): boolean {
	const after = folded.slice(end).replace(/^ +/, '');
	const isUnbrokenAccount = /^\d{10,}$/.test(rawSlice) && folded[end] === ' ';
	for (const suffix of isUnbrokenAccount ? UNAMBIGUOUS_CURRENCY_SUFFIXES : CURRENCY_SUFFIXES) {
		if (after.startsWith(suffix)) {
			const nextIdx = suffix.length;
			if (nextIdx === after.length || !isAsciiAlphaNumCode(after.charCodeAt(nextIdx))) {
				return true;
			}
		}
	}
	return THOUSANDS_GROUPED_AMOUNT_REGEX.test(rawSlice);
}

function isDateOrTime(folded: string, start: number, end: number, rawSlice: string): boolean {
	if (/(?:\/|\d:)$/.test(folded.slice(Math.max(0, start - 2), start))) return true;
	if (end < folded.length && (folded[end] === '/' || folded[end] === ':')) return true;
	if (/[-.]/.test(rawSlice)) {
		const parts = rawSlice.split(/[-.]/);
		if (
			parts.length === 3 &&
			((parts[0].length === 4 && parts[1].length <= 2 && parts[2].length <= 2) ||
				(parts[0].length <= 2 && parts[1].length <= 2 && parts[2].length === 4))
		) {
			return true;
		}
	}
	return false;
}

function hasOnlyPairLabels(text: string): boolean {
	if (HELD_AT_BANK_REGEX.test(text)) return true;
	return !LETTER_OR_NUMBER_REGEX.test(text.replace(HOLDER_FIELD_REGEX, ' ').replace(PAIR_LABEL_WORDS_REGEX, ' '));
}

function hasClearAccountEnd(folded: string, end: number, bankMatches: readonly BankMatch[]): boolean {
	if (CLEAR_ACCOUNT_END_REGEX.test(folded.slice(end))) return true;
	return bankMatches.some((bank) => bank.start >= end && hasOnlyPairLabels(folded.slice(end, bank.start)));
}

function endsWithSeparateNumber(folded: string, end: number, rawSlice: string, bankMatches: readonly BankMatch[]): boolean {
	const rest = folded.slice(end);
	const groupSizes = rawSlice.split(/[ .-]/).map((group) => group.length);
	const [lastSize, previousSize = 0] = [...groupSizes].reverse();
	if (lastSize <= 2 && DAY_OR_HOUR_UNIT_REGEX.test(rest)) return true;
	if (lastSize < previousSize && !hasClearAccountEnd(folded, end, bankMatches)) return true;
	if (SMALL_LAST_GROUP_REGEX.test(rawSlice)) {
		if (DECIMAL_AFTER_REGEX.test(rest) || (lastSize < previousSize && SPACED_DECIMAL_AFTER_REGEX.test(rest))) return true;
		if ((groupSizes.length > 3 || !rest.startsWith(' ')) && RANGE_AFTER_REGEX.test(rest)) return true;
	}
	if (FOUR_DIGIT_AMOUNT_GROUP_REGEX.test(rawSlice) && (RANGE_AFTER_REGEX.test(rest) || NGAN_AFTER_REGEX.test(rest))) return true;
	const nextSize = NEXT_GROUP_WITH_DECIMAL_REGEX.exec(rest)?.[1].length ?? 0;
	if (groupSizes.length > 1 && (nextSize > 3 || (groupSizes.length === 2 && nextSize === lastSize))) return true;
	const [firstSize, ...nextSizes] = groupSizes.slice(0, -1);
	return groupSizes.length > 3 && nextSizes.some((size) => size !== nextSizes[0] || size < firstSize);
}

function isExplicitlyLabeledPhone(folded: string, beforeIndex: number): boolean {
	const recent = folded.slice(Math.max(0, beforeIndex - 20), beforeIndex).replace(/^[ :\t-]+|[ :\t-]+$/g, '');
	for (const label of PHONE_LABEL_WORDS) {
		if (recent.endsWith(label)) {
			const beforeLabelIdx = recent.length - label.length;
			if (beforeLabelIdx === 0 || !isAsciiAlphaNumCode(recent.charCodeAt(beforeLabelIdx - 1))) {
				if (!EXPLICIT_ACCOUNT_LABELS.some((accLabel) => recent.endsWith(accLabel))) {
					return true;
				}
			}
		}
	}
	return false;
}

function isNapasCardNumber(digits: string): boolean {
	return digits.length >= 16 && digits.length <= 19 && digits.startsWith('9704') && /^\d+$/.test(digits);
}

function lastWholePhraseEnd(text: string, phrase: string): number {
	let idx = text.lastIndexOf(phrase);
	while (idx !== -1) {
		if (isWordBoundary(text, idx, idx + phrase.length)) return idx + phrase.length;
		idx = idx > 0 ? text.lastIndexOf(phrase, idx - 1) : -1;
	}
	return -1;
}

function clauseHasWord(folded: string, start: number, words: readonly string[]): boolean {
	const clause = folded.slice(0, start).split(CLAUSE_BREAK_REGEX).pop() ?? '';
	return words.some((word) => containsWholePhrase(word, clause));
}

function isBalanceOrSecretCode(folded: string, start: number): boolean {
	return clauseHasWord(folded, start, NON_ACCOUNT_NUMBER_WORDS);
}

function isLabelAloneOnLineAbove(folded: string, start: number): boolean {
	const lineStart = folded.lastIndexOf('\n', start - 1) + 1;
	const lineAbove = folded.slice(0, lineStart).trimEnd().split('\n').pop() ?? '';
	return [...OTHER_NUMBER_LABELS, ...ORDER_LABELS].includes(lineAbove.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''));
}

function isNamedAsOtherNumber(folded: string, start: number, end: number): boolean {
	return (
		clauseHasWord(folded, start, OTHER_NUMBER_LABELS) ||
		ORDER_LABEL_BEFORE_REGEX.test(folded.slice(0, start)) ||
		OTHER_LABEL_AFTER_REGEX.test(folded.slice(end)) ||
		isLabelAloneOnLineAbove(folded, start)
	);
}

function startsWithSeparateNumber(folded: string, account: AccountCandidate, bank: BankMatch): boolean {
	const { start, end, normalizedAccount } = account;
	const rawSlice = folded.slice(start, end);
	const groupSizes = rawSlice.split(/[ .-]/).map((group) => group.length);
	const [firstSize, secondSize = 0] = groupSizes;
	if (firstSize < secondSize && normalizedAccount.length - firstSize >= MIN_UNLABELED_ACCOUNT_LENGTH) return true;
	if (groupSizes.length > 2 && YEAR_GROUP_REGEX.test(rawSlice)) return true;
	if (groupSizes.length > 3 && normalizedAccount.length > MAX_GROUPED_ACCOUNT_LENGTH) return true;
	if (bank.start < start) return false;

	const before = folded.slice(0, start);
	if (NUMBER_BEFORE_REGEX.test(before)) return true;
	if (!WORD_BEFORE_REGEX.test(before) || DESTINATION_WORD_BEFORE_REGEX.test(before)) return false;
	return firstSize < secondSize || (groupSizes.length > 3 && !KNOWN_FOUR_GROUP_ACCOUNT_REGEX.test(rawSlice));
}

function lastLabelEnd(text: string, labels: readonly string[]): number {
	return Math.max(...labels.map((label) => lastWholePhraseEnd(text, label)));
}

function isLabeledAccount(folded: string, start: number, digits: string, bankMatches: readonly BankMatch[]): boolean {
	const windowStart = Math.max(0, start - ACCOUNT_LABEL_WINDOW);
	const recent = folded.slice(windowStart, start);
	const labelEnd = lastLabelEnd(recent, EXPLICIT_ACCOUNT_LABELS);
	if (labelEnd === -1 || isBalanceOrSecretCode(folded, start)) return false;

	const isRoundAmount = digits.endsWith('000');
	const gap = recent.slice(labelEnd);
	if (!LETTER_OR_NUMBER_REGEX.test(gap)) return !isRoundAmount || lastLabelEnd(recent, ACCOUNT_NUMBER_LABELS) === labelEnd;

	const gapStart = windowStart + labelEnd;
	const gapChars = gap.split('');
	for (const { start: bankStart, end: bankEnd } of bankMatches) {
		if (bankStart >= gapStart && bankEnd <= start) gapChars.fill(' ', bankStart - gapStart, bankEnd - gapStart);
	}
	const gapWithoutBankNames = gapChars.join('').replace(GENERIC_BANK_WORDS_REGEX, ' ');
	return !isRoundAmount && !LETTER_OR_NUMBER_REGEX.test(gapWithoutBankNames);
}

interface AccountCandidate {
	normalizedAccount: string;
	start: number;
	end: number;
}

interface FoundNumbers {
	accounts: AccountCandidate[];
	longNumbers: AccountCandidate[];
}

function isUnlabeledAccount(folded: string, account: AccountCandidate, bankMatches: readonly BankMatch[]): boolean {
	const digits = account.normalizedAccount;
	return (
		digits.length >= MIN_UNLABELED_ACCOUNT_LENGTH &&
		!digits.endsWith('000') &&
		!HOTLINE_REGEX.test(digits) &&
		!isNamedAsOtherNumber(folded, account.start, account.end) &&
		bankMatches.some(
			(bank) =>
				!bank.isEverydayPhrase &&
				BANK_PHRASE_LINK_REGEX.test(textBetween(folded, bank, account)) &&
				!startsWithSeparateNumber(folded, account, bank) &&
				!isNamedAsOtherNumber(folded, Math.min(bank.start, account.start), Math.max(bank.end, account.end))
		)
	);
}

function isSourceAccount(folded: string, account: AccountCandidate, bankMatches: readonly BankMatch[], hasLaterAccount: boolean): boolean {
	const destinationRegex = hasLaterAccount ? DESTINATION_AFTER_DETAILS_REGEX : DESTINATION_AFTER_REGEX;
	return bankMatches.some(
		(bank) =>
			isLinkedToAccount(folded, bank, account) &&
			SOURCE_BANK_BEFORE_REGEX.test(folded.slice(0, Math.min(bank.start, account.start))) &&
			destinationRegex.test(folded.slice(Math.max(bank.end, account.end)))
	);
}

function findNumbers(folded: string, bankMatches: readonly BankMatch[]): FoundNumbers {
	const candidates: AccountCandidate[] = [];
	const unlabeled: AccountCandidate[] = [];
	const longNumbers: AccountCandidate[] = [];

	ACCOUNT_CANDIDATE_REGEX.lastIndex = 0;
	let match: RegExpExecArray | null;
	while ((match = ACCOUNT_CANDIDATE_REGEX.exec(folded)) !== null) {
		const rawSlice = match[1];
		const end = match.index + match[0].length;
		const start = end - rawSlice.length;
		const digits = rawSlice.replace(/[ .-]/g, '');
		if (digits.length < 6 || digits.length > MAX_ACCOUNT_LENGTH) continue;

		if (isCurrencyAmount(folded, end, rawSlice)) continue;
		if (isDateOrTime(folded, start, end, rawSlice)) continue;
		if (isExplicitlyLabeledPhone(folded, start)) continue;

		const account = { normalizedAccount: digits, start, end };
		if (digits.length >= MIN_UNLABELED_ACCOUNT_LENGTH && !digits.endsWith('000') && !isNamedAsOtherNumber(folded, start, end)) {
			longNumbers.push(account);
		}
		if (endsWithSeparateNumber(folded, end, rawSlice, bankMatches)) continue;
		if (isNapasCardNumber(digits) || isLabeledAccount(folded, start, digits, bankMatches)) candidates.push(account);
		else if (isUnlabeledAccount(folded, account, bankMatches)) unlabeled.push(account);
	}

	LABELED_ALPHANUMERIC_ACCOUNT_REGEX.lastIndex = 0;
	while ((match = LABELED_ALPHANUMERIC_ACCOUNT_REGEX.exec(folded)) !== null) {
		const rawValue = (match[1] ?? '').toUpperCase();
		if (rawValue.length < 6 || rawValue.length > MAX_ACCOUNT_LENGTH || !/[A-Z]/.test(rawValue) || !/\d/.test(rawValue)) continue;
		if (COMPACT_AMOUNT_REGEX.test(match[1])) continue;
		const valueOffset = match[0].length - match[1].length;
		const start = match.index + valueOffset;
		if (isBalanceOrSecretCode(folded, start)) continue;
		const end = start + rawValue.length;
		if (candidates.some((c) => c.start < end && c.end > start)) continue;
		candidates.push({ normalizedAccount: rawValue, start, end });
	}

	const accounts = [...candidates, ...unlabeled];
	const isPayee = (account: AccountCandidate) => {
		const hasLaterAccount = accounts.some((other) => other.start >= account.end && other.normalizedAccount !== account.normalizedAccount);
		return !isSourceAccount(folded, account, bankMatches, hasLaterAccount);
	};
	const payees = candidates.filter(isPayee);
	const payeeNumbers = longNumbers.filter(isPayee);
	if (payees.length) return { accounts: payees, longNumbers: payeeNumbers };
	const hasOneLongNumber = new Set(payeeNumbers.map((number) => number.normalizedAccount)).size <= 1;
	return { accounts: hasOneLongNumber ? unlabeled.filter(isPayee) : [], longNumbers: payeeNumbers };
}

function textBetween(folded: string, bank: BankMatch, account: AccountCandidate): string {
	return bank.end <= account.start ? folded.slice(bank.end, account.start) : folded.slice(account.end, bank.start);
}

function isLinkedToAccount(folded: string, bank: BankMatch, account: AccountCandidate): boolean {
	return BANK_ACCOUNT_LINK_REGEX.test(textBetween(folded, bank, account));
}

function isSourceBank(folded: string, bank: BankMatch, account: AccountCandidate): boolean {
	return SOURCE_BANK_BEFORE_REGEX.test(folded.slice(0, bank.start)) && !isLinkedToAccount(folded, bank, account);
}

function isAdjacentTo(folded: string, bank: BankMatch, account: AccountCandidate): boolean {
	return hasOnlyPairLabels(textBetween(folded, bank, account));
}

function isPhraseLinkedBeforeAccount(folded: string, phrase: BankMatch, account: AccountCandidate): boolean {
	return phrase.end <= account.start && BANK_PHRASE_LINK_REGEX.test(folded.slice(phrase.end, account.start));
}

function isNextToAnotherNumber(folded: string, bank: BankMatch, { accounts: [account], longNumbers }: FoundNumbers): boolean {
	if (!textBetween(folded, bank, account).includes('\n')) return false;
	const lineStart = folded.lastIndexOf('\n', bank.start) + 1;
	const lineEnd = bank.end + folded.slice(bank.end).split('\n')[0].length;
	return longNumbers.some(
		({ normalizedAccount, start }) =>
			normalizedAccount !== account.normalizedAccount &&
			start >= lineStart &&
			!folded.slice(lineEnd, start).trim() &&
			(!MOBILE_NUMBER_REGEX.test(normalizedAccount) || MOBILE_NUMBER_REGEX.test(account.normalizedAccount))
	);
}

function belongsToAnotherAccount(folded: string, bank: BankMatch, account: AccountCandidate): boolean {
	const nextAccountRegex = isLinkedToAccount(folded, bank, account) ? NEXT_ACCOUNT_REGEX : NEXT_ACCOUNT_AFTER_BREAK_REGEX;
	const gap = nextAccountRegex.exec(folded.slice(bank.end));
	return gap !== null && bank.end + gap[0].length !== account.start;
}

function findOnlyBank(folded: string, numbers: FoundNumbers, bankMatches: readonly BankMatch[]): BankMatch | undefined {
	const [account] = numbers.accounts;
	const separateMatches = bankMatches.filter((match) => match.end <= account.start || match.start >= account.end);
	const bankNames = separateMatches.filter((match) => !match.isEverydayPhrase);
	const isBankNameLinked = bankNames.some((name) => isLinkedToAccount(folded, name, account));
	const isBankPhrase = bankNames.length ? isPossibleBankPhrase : isClearBankPhrase;
	const bankPhrases = separateMatches.filter(
		(match) =>
			match.isEverydayPhrase &&
			isBankPhrase(folded, match.start) &&
			(!isBankNameLinked || isPhraseLinkedBeforeAccount(folded, match, account))
	);

	const banks = [...bankNames, ...bankPhrases];
	if (new Set(banks.map((match) => match.bank.bin)).size !== 1) return undefined;
	return banks.find(
		(match) =>
			isAdjacentTo(folded, match, account) &&
			!belongsToAnotherAccount(folded, match, account) &&
			!isNextToAnotherNumber(folded, match, numbers) &&
			!isSourceBank(folded, match, account)
	);
}

export function detectBankTransferInText(text?: string | null, options?: BankTransferDetectOptions): IBankTransferOnMessage | undefined {
	if (!text) return undefined;
	const byteLength = utf8Bytes(text).length;
	if (byteLength < 8 || byteLength > MAX_INSPECTABLE_UTF8_BYTES || !hasSixDigitsOrAccountLabel(text)) {
		return undefined;
	}

	const masked = maskExcludedSpans(text, options);
	if (!hasSixDigitsOrAccountLabel(masked)) return undefined;

	const folded = foldVietnameseDiacritics(clarifyCurrencyWords(masked)).toLowerCase();
	const bankMatches = findBankMatches(folded);
	if (!bankMatches.length) return undefined;

	const numbers = findNumbers(folded, bankMatches);
	if (new Set(numbers.accounts.map((account) => account.normalizedAccount)).size !== 1) return undefined;

	const bankMatch = findOnlyBank(folded, numbers, bankMatches);
	if (!bankMatch) return undefined;
	const acc = numbers.accounts[0].normalizedAccount;
	if (!findAccountUtf16Range(text, acc)) return undefined;

	return buildBankTransferMetadata({
		bin: bankMatch.bank.bin,
		acc,
		serviceCode: isNapasCardNumber(acc) ? 'QRIBFTTC' : 'QRIBFTTA'
	});
}

export function detectBankTransferInPayload(
	content?: IMessageSendPayload | null,
	mentions?: ReadonlyArray<Pick<ApiMessageMention, 's' | 'e'>>
): IBankTransferOnMessage | undefined {
	if (!content?.t || content.e2ee) return undefined;
	const excludedSpans: ExcludedTextSpan[] = [
		...(content.hg ?? []),
		...(content.ej ?? []),
		...(content.lk ?? []),
		...(content.vk ?? []),
		...(content.lky ?? []),
		...(content.pre ?? []),
		...(mentions ?? [])
	];
	return detectBankTransferInText(content.t, {
		markdownList: content.mk,
		excludedSpans
	});
}

export function withBankTransfer<T extends object>(content: T, bk: IBankTransferOnMessage): T & { bk: IBankTransferOnMessage } {
	return { ...content, bk };
}

export function withoutBankTransfer<T extends object>(content: T): Omit<T, 'bk'> {
	const { bk: _bk, ...rest } = content as T & { bk?: unknown };
	return rest;
}

function parseBankTransferItem(item: unknown): IBankTransferOnMessage | undefined {
	if (!item || typeof item !== 'object') return undefined;
	const record = item as Record<string, unknown>;
	if (typeof record.bin !== 'string' || typeof record.acc !== 'string') return undefined;
	const acc = record.acc.trim().replace(/[^A-Za-z0-9]/g, '');
	if (acc.length < 6 || acc.length > MAX_ACCOUNT_LENGTH) return undefined;
	const rawSvc = typeof record.svc === 'string' ? record.svc.toUpperCase() : undefined;
	return buildBankTransferMetadata({
		bin: record.bin,
		acc,
		serviceCode: rawSvc === 'QRIBFTTC' ? 'QRIBFTTC' : 'QRIBFTTA',
		name: typeof record.name === 'string' ? record.name : undefined,
		amount: typeof record.am === 'string' ? record.am : undefined,
		note: typeof record.tn === 'string' ? record.tn : undefined
	});
}

export function extractBankTransfer(content: unknown): IBankTransferOnMessage | undefined {
	const parsed = typeof content === 'string' ? safeJSONParse(content) : content;
	if (!parsed || typeof parsed !== 'object') return undefined;
	const rawBk = (parsed as { bk?: unknown }).bk;
	if (Array.isArray(rawBk)) {
		for (const item of rawBk) {
			const valid = parseBankTransferItem(item);
			if (valid) return valid;
		}
		return undefined;
	}
	return parseBankTransferItem(rawBk);
}

function isSameBankTransfer(a: IBankTransferOnMessage, b: IBankTransferOnMessage): boolean {
	return a.bin === b.bin && a.acc === b.acc && a.svc === b.svc && a.name === b.name && a.am === b.am && a.tn === b.tn;
}

export function extractImageBankTransfer(
	content: unknown,
	mentions?: ReadonlyArray<Pick<ApiMessageMention, 's' | 'e'>>
): IBankTransferOnMessage | undefined {
	const parsed = typeof content === 'string' ? safeJSONParse(content) : content;
	const bk = extractBankTransfer(parsed);
	if (!bk) return undefined;
	const textBk = detectBankTransferInPayload(parsed as IMessageSendPayload, mentions);
	return textBk && isSameBankTransfer(textBk, bk) ? undefined : bk;
}

export function applyTextBankTransfer(
	content: IMessageSendPayload,
	mentions?: ReadonlyArray<Pick<ApiMessageMention, 's' | 'e'>>
): IMessageSendPayload {
	const base = withoutBankTransfer(content) as IMessageSendPayload;
	if (base.e2ee) return base;
	const detected = detectBankTransferInPayload(base, mentions);
	return detected ? withBankTransfer(base, detected) : base;
}
