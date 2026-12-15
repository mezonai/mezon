import type { ApiPubKey } from 'mezon-js';
import type { IMessageWithUser } from '../types';
import { KeyStore, KeyStoreError } from './keystore';
import { arrayBufferEqual, concatArrayBuffers, eqSet } from './utils';

const CurveName = 'P-256';
const SignAlgo = { name: 'ECDSA', hash: 'SHA-256' };

const PubKeyIDLen = 32;
const AESGCMIVLen = 12;
const AESCTRIVLen = 16;

const AESWrapKeyFormat = 'raw';
const PrivateKeyExportFormat = 'jwk';

export class E2EEError extends Error {}
export class E2EEValidationError extends E2EEError {
	constructor() {
		super('integrity check failed');
	}
}
export class E2EEUnknownRecipient extends E2EEError {
	constructor() {
		super('unknown recipient');
	}
}
export class E2EEInvalidPrivKey extends E2EEError {
	constructor() {
		super('invalid private key metadata');
	}
}
export class E2EEInvalidJSONMessage extends E2EEError {
	constructor() {
		super('invalid message data');
	}
}

function getCrypto(): Crypto {
	const cryptoObj = globalThis.crypto;
	if (!cryptoObj) {
		throw new E2EEError('Web Crypto API is not available');
	}
	return cryptoObj;
}

function getSubtle(): SubtleCrypto {
	const subtleObj = getCrypto().subtle;
	if (!subtleObj) {
		throw new E2EEError('Web Crypto subtle API is not available');
	}
	return subtleObj;
}

function isOperationError(error: unknown): boolean {
	return typeof error === 'object' && error !== null && 'name' in error && (error as { name?: unknown }).name === 'OperationError';
}

type B64Str = string;
type B64OrBuf = B64Str | ArrayBuffer | Uint8Array;

interface PublicKeyMaterialJSONImpl<Bin extends B64OrBuf> {
	sign: Bin;
	encr: Bin;
}
export type PublicKeyMaterialJSON =
	| PublicKeyMaterialJSONImpl<B64Str>
	| PublicKeyMaterialJSONImpl<ArrayBuffer>
	| PublicKeyMaterialJSONImpl<Uint8Array>;

function base64Encode(buf: ArrayBuffer | Uint8Array): string {
	const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
	let binary = '';
	const chunkSize = 0x8000;
	for (let i = 0; i < bytes.length; i += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
	}
	return btoa(binary);
}

function base64Decode(str: string): ArrayBuffer {
	return Uint8Array.from(atob(str), (c) => c.charCodeAt(0)).buffer;
}

function arrayBufferString(buf: ArrayBuffer | Uint8Array): string {
	const decoder = new TextDecoder();
	return decoder.decode(buf);
}

function fencb64(tob64: boolean) {
	return tob64 ? base64Encode : arrayBufferString;
}

function stringArrayBuffer(str: string): ArrayBuffer {
	const enc = new TextEncoder();
	const bytes = enc.encode(str);
	return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function fdecb64(fromb64: boolean) {
	return fromb64 ? base64Decode : stringArrayBuffer;
}

function toArrayBuffer(val: B64OrBuf, fromb64: boolean): ArrayBuffer {
	if (val instanceof Uint8Array) {
		return val.buffer.slice(val.byteOffset, val.byteOffset + val.byteLength) as ArrayBuffer;
	}
	if (val instanceof ArrayBuffer) {
		return val;
	}
	if (typeof val === 'string') {
		return fdecb64(fromb64)(val);
	}
	throw new E2EEInvalidJSONMessage();
}

export class PublicKeyMaterial {
	readonly ecdh: CryptoKey;
	readonly ecdsa: CryptoKey;
	cachedID: ArrayBuffer | null;

	constructor(ecdh: CryptoKey, ecdsa: CryptoKey) {
		this.ecdh = ecdh;
		this.ecdsa = ecdsa;
		this.cachedID = null;
	}

	async jsonable(tob64 = true): Promise<PublicKeyMaterialJSON> {
		const subtle = getSubtle();
		const encData = fencb64(tob64);
		const ecdhData = await subtle.exportKey('raw', this.ecdh);
		const ecdsaData = await subtle.exportKey('raw', this.ecdsa);
		return {
			sign: encData(ecdsaData),
			encr: encData(ecdhData)
		};
	}

	static async fromJsonable(obj: PublicKeyMaterialJSON | ApiPubKey, fromb64 = true): Promise<PublicKeyMaterial> {
		if (!obj || !obj.encr || !obj.sign) {
			throw new E2EEInvalidJSONMessage();
		}
		const subtle = getSubtle();
		const ecdh = await subtle.importKey('raw', toArrayBuffer(obj.encr, fromb64), { name: 'ECDH', namedCurve: CurveName }, true, []);
		const ecdsa = await subtle.importKey('raw', toArrayBuffer(obj.sign, fromb64), { name: 'ECDSA', namedCurve: CurveName }, true, ['verify']);
		return new PublicKeyMaterial(ecdh, ecdsa);
	}

	async id() {
		if (this.cachedID !== null) {
			return this.cachedID;
		}
		const subtle = getSubtle();
		const data_ecdh = subtle.exportKey('raw', this.ecdh);
		const data_ecdsa = subtle.exportKey('raw', this.ecdsa);
		const data = concatArrayBuffers(...(await Promise.all([data_ecdh, data_ecdsa])));
		const ret = await subtle.digest('SHA-256', data);
		this.cachedID = ret;
		return ret;
	}
}

export interface PrivateKeyMaterialJSON {
	version: number;
	sign: JsonWebKey;
	encr: JsonWebKey;
}

export class PrivateKeyMaterial {
	readonly ecdh: CryptoKeyPair;
	readonly ecdsa: CryptoKeyPair;
	readonly pubkeyObj: PublicKeyMaterial;

	static readonly JSON_FORMAT_VERSION = 1;

	constructor(ecdh: CryptoKeyPair, ecdsa: CryptoKeyPair) {
		this.ecdh = ecdh;
		this.ecdsa = ecdsa;
		this.pubkeyObj = new PublicKeyMaterial(this.ecdh.publicKey, this.ecdsa.publicKey);
	}

	async pubKeyID() {
		return (await this.pubKey()).id();
	}

	static async create(exportable = true): Promise<PrivateKeyMaterial> {
		const subtle = getSubtle();
		const ecdh_key = subtle.generateKey(
			{
				name: 'ECDH',
				namedCurve: CurveName
			},
			exportable,
			['deriveBits']
		);
		const ecdsa_key = subtle.generateKey(
			{
				name: 'ECDSA',
				namedCurve: CurveName
			},
			exportable,
			['sign', 'verify']
		);
		const keys = await Promise.all([ecdh_key, ecdsa_key]);

		return new PrivateKeyMaterial(keys[0], keys[1]);
	}

	public async jsonable(tob64: boolean): Promise<PrivateKeyMaterialJSON> {
		const subtle = getSubtle();
		const ecdsaExport = await subtle.exportKey(PrivateKeyExportFormat, this.ecdsa.privateKey);
		const ecdhExport = await subtle.exportKey(PrivateKeyExportFormat, this.ecdh.privateKey);
		return {
			sign: ecdsaExport,
			encr: ecdhExport,
			version: PrivateKeyMaterial.JSON_FORMAT_VERSION
		};
	}

	private static checkJWK(jwk: JsonWebKey | undefined, usages: Set<string>) {
		if (!jwk || jwk.kty !== 'EC' || jwk.crv !== CurveName || !eqSet(new Set(jwk.key_ops), usages)) {
			throw new E2EEInvalidPrivKey();
		}
	}

	static async fromJsonable(data: PrivateKeyMaterialJSON, fromb64: boolean, exportable: boolean): Promise<PrivateKeyMaterial> {
		if (!data || typeof data !== 'object') {
			throw new E2EEInvalidPrivKey();
		}
		this.checkJWK(data.sign, new Set(['sign']));
		this.checkJWK(data.encr, new Set(['deriveBits']));
		const subtle = getSubtle();
		const privSign: JsonWebKey = { ...data.sign, ext: exportable };
		const privEncr: JsonWebKey = { ...data.encr, ext: exportable };
		const ecdsaPrivateKey = await subtle.importKey(PrivateKeyExportFormat, privSign, { name: 'ECDSA', namedCurve: CurveName }, exportable, [
			'sign'
		]);
		const ecdhPrivateKey = await subtle.importKey(PrivateKeyExportFormat, privEncr, { name: 'ECDH', namedCurve: CurveName }, exportable, [
			'deriveBits'
		]);

		const pubSign: JsonWebKey = { ...data.sign, ext: true, key_ops: ['verify'] };
		delete pubSign.d;
		const ecdsaPublicKey = await subtle.importKey(PrivateKeyExportFormat, pubSign, { name: 'ECDSA', namedCurve: CurveName }, true, ['verify']);

		const pubEncr: JsonWebKey = { ...data.encr, ext: true, key_ops: [] };
		delete pubEncr.d;
		const ecdhPublicKey = await subtle.importKey(PrivateKeyExportFormat, pubEncr, { name: 'ECDH', namedCurve: CurveName }, true, []);

		return new PrivateKeyMaterial(
			{
				privateKey: ecdhPrivateKey,
				publicKey: ecdhPublicKey
			},
			{
				privateKey: ecdsaPrivateKey,
				publicKey: ecdsaPublicKey
			}
		);
	}

	public async save(ks: KeyStore, userID: string, erase = false) {
		return Promise.all([ks.saveKey(`ecdh_${userID}`, this.ecdh, erase), ks.saveKey(`ecdsa_${userID}`, this.ecdsa, erase)]);
	}

	static async load(ks: KeyStore, userID: string): Promise<PrivateKeyMaterial> {
		const ecdh_key = ks.loadKey(`ecdh_${userID}`);
		const ecdsa_key = ks.loadKey(`ecdsa_${userID}`);
		const values = await Promise.all([ecdh_key, ecdsa_key]);
		return new PrivateKeyMaterial(values[0], values[1]);
	}

	privSignKey(): CryptoKey {
		return this.ecdsa.privateKey;
	}

	pubSignKey(): CryptoKey {
		return this.ecdsa.publicKey;
	}

	pubECDHKey(): CryptoKey {
		return this.ecdh.publicKey;
	}

	pubKey(): PublicKeyMaterial {
		return this.pubkeyObj;
	}

	async exportToFile(name: string): Promise<void> {
		const jsonableData = await this.jsonable(true);
		const jsonString = JSON.stringify(jsonableData);
		const blob = new Blob([jsonString], { type: 'application/json' });
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = name;
		document.body.appendChild(a);
		a.click();
		document.body.removeChild(a);
		URL.revokeObjectURL(url);
	}

	static async importFromFile(file: File, exportable = false): Promise<PrivateKeyMaterial> {
		return new Promise((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = async (event) => {
				try {
					const jsonString = event.target?.result as string;
					const jsonData = JSON.parse(jsonString);
					const privateKeyMaterial = await PrivateKeyMaterial.fromJsonable(jsonData, true, exportable);
					resolve(privateKeyMaterial);
				} catch (error) {
					reject(error);
				}
			};
			reader.onerror = (error) => reject(error);
			reader.readAsText(file);
		});
	}

	static async importFromFileAndSave(file: File, userID: string): Promise<void> {
		const privateKeyMaterial = await this.importFromFile(file);
		const keyStore = await KeyStore.open();

		try {
			await keyStore.saveKey(`ecdh_${userID}`, privateKeyMaterial.ecdh, true);
			await keyStore.saveKey(`ecdsa_${userID}`, privateKeyMaterial.ecdsa, true);
		} finally {
			await keyStore.close();
		}
	}

	async encryptWithPIN(pin: string): Promise<string> {
		const cryptoObj = getCrypto();
		const subtle = getSubtle();
		const salt = cryptoObj.getRandomValues(new Uint8Array(16));
		const keyMaterial = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits', 'deriveKey']);

		const key = await subtle.deriveKey(
			{
				name: 'PBKDF2',
				salt,
				iterations: 100000,
				hash: 'SHA-256'
			},
			keyMaterial,
			{ name: 'AES-GCM', length: 256 },
			false,
			['encrypt']
		);

		const iv = cryptoObj.getRandomValues(new Uint8Array(12));
		const privateKeyData = await this.jsonable(true);
		const encryptedData = await subtle.encrypt(
			{
				name: 'AES-GCM',
				iv
			},
			key,
			new TextEncoder().encode(JSON.stringify(privateKeyData))
		);

		const encryptedArray = new Uint8Array(salt.length + iv.length + encryptedData.byteLength);
		encryptedArray.set(salt, 0);
		encryptedArray.set(iv, salt.length);
		encryptedArray.set(new Uint8Array(encryptedData), salt.length + iv.length);

		return base64Encode(encryptedArray);
	}

	static async decryptWithPIN(encryptedData: string, pin: string, exportable = false): Promise<PrivateKeyMaterial> {
		const subtle = getSubtle();
		const encryptedArray = new Uint8Array(base64Decode(encryptedData));
		if (encryptedArray.byteLength <= 28) {
			throw new E2EEInvalidPrivKey();
		}

		const salt = encryptedArray.slice(0, 16);
		const iv = encryptedArray.slice(16, 28);
		const data = encryptedArray.slice(28);

		const keyMaterial = await subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits', 'deriveKey']);

		const key = await subtle.deriveKey(
			{
				name: 'PBKDF2',
				salt,
				iterations: 100000,
				hash: 'SHA-256'
			},
			keyMaterial,
			{ name: 'AES-GCM', length: 256 },
			false,
			['decrypt']
		);

		const decryptedData = await subtle.decrypt(
			{
				name: 'AES-GCM',
				iv
			},
			key,
			data
		);

		const privateKeyData = JSON.parse(new TextDecoder().decode(decryptedData));
		return PrivateKeyMaterial.fromJsonable(privateKeyData, true, exportable);
	}
}

export async function getECPubkeyID(pubkey: CryptoKey): Promise<ArrayBuffer> {
	const subtle = getSubtle();
	const data = await subtle.exportKey('raw', pubkey);
	return subtle.digest('SHA-256', data);
}

export async function pubkeyEqual(A: PublicKeyMaterial, B: PublicKeyMaterial): Promise<boolean> {
	const idA = await A.id();
	const idB = await B.id();
	return arrayBufferEqual(idA, idB);
}

type EncryptedKeyWithIDTy = [ArrayBuffer, ArrayBuffer];
type EncryptedKeyTy = EncryptedKeyWithIDTy[];

interface EncryptedP2PMessageJSONImpl<Bin extends B64OrBuf> {
	version: number;
	signature: Bin;
	iv: Bin;
	pubECDHE: Bin;
	encryptedKey: [Bin, Bin][];
	encryptedData: Bin;
}
export type EncryptedP2PMessageJSON = EncryptedP2PMessageJSONImpl<B64Str> | EncryptedP2PMessageJSONImpl<ArrayBuffer>;

export function isEncryptedP2PMessageJSON(obj: any, hasb64 = true): obj is EncryptedP2PMessageJSON {
	if (typeof obj !== 'object' || obj === null) {
		return false;
	}
	const strOrArray = hasb64 ? (v: any) => typeof v === 'string' : (v: any) => v instanceof ArrayBuffer;
	try {
		if (!Array.isArray(obj.encryptedKey)) {
			return false;
		}
		for (const item of obj.encryptedKey) {
			if (!Array.isArray(item) || item.length !== 2) {
				return false;
			}
			const [kid, key] = item;
			if (!strOrArray(kid) || !strOrArray(key)) {
				return false;
			}
		}
		return (
			typeof obj.version === 'number' &&
			strOrArray(obj.signature) &&
			strOrArray(obj.iv) &&
			strOrArray(obj.pubECDHE) &&
			strOrArray(obj.encryptedData)
		);
	} catch {
		return false;
	}
}

export class EncryptedP2PMessage {
	version: number = EncryptedP2PMessage.JSON_FORMAT_VERSION;
	signature!: ArrayBuffer;
	iv!: Uint8Array;
	pubECDHE!: CryptoKey;
	encryptedKey!: EncryptedKeyTy;
	encryptedData!: ArrayBuffer;

	static readonly LEGACY_JSON_FORMAT_VERSION = 1;
	static readonly JSON_FORMAT_VERSION = 2;

	private static async deriveSharedKey(pubkey: CryptoKey, privkey: CryptoKey, usage: 'wrapKey' | 'unwrapKey', version: number): Promise<CryptoKey> {
		const subtle = getSubtle();
		const sharedECDH = await subtle.deriveBits({ name: 'ECDH', public: pubkey }, privkey, 32 * 8);
		const sharedHash = await subtle.digest('SHA-256', sharedECDH);
		const keyByteLength = version === EncryptedP2PMessage.LEGACY_JSON_FORMAT_VERSION ? 16 : 32;
		return subtle.importKey('raw', new DataView(sharedHash, 0, keyByteLength), { name: 'AES-KW' }, false, [usage]);
	}

	static async encrypt(data: BufferSource, sign: PrivateKeyMaterial, pubkeys: Array<PublicKeyMaterial>): Promise<EncryptedP2PMessage> {
		const cryptoObj = getCrypto();
		const subtle = getSubtle();
		const ret = new EncryptedP2PMessage();
		ret.version = EncryptedP2PMessage.JSON_FORMAT_VERSION;
		ret.iv = new Uint8Array(AESGCMIVLen);
		cryptoObj.getRandomValues(ret.iv);
		const msgKey = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
		const ecdheKey = await subtle.generateKey(
			{
				name: 'ECDH',
				namedCurve: CurveName
			},
			false,
			['deriveBits']
		);
		ret.pubECDHE = ecdheKey.publicKey;

		const keysProm: Promise<EncryptedKeyWithIDTy>[] = [];
		for (const pubkey of pubkeys) {
			const gen = async (): Promise<EncryptedKeyWithIDTy> => {
				const pubkeyID = pubkey.id();
				const sharedKey = await EncryptedP2PMessage.deriveSharedKey(pubkey.ecdh, ecdheKey.privateKey, 'wrapKey', ret.version);
				const encrMsgKey = await subtle.wrapKey(AESWrapKeyFormat, msgKey, sharedKey, 'AES-KW');
				return [await pubkeyID, encrMsgKey];
			};
			keysProm.push(gen());
		}

		ret.encryptedKey = await Promise.all(keysProm);
		const aad = await ret.buildAAD();
		ret.encryptedData = await subtle.encrypt({ name: 'AES-GCM', iv: ret.iv, additionalData: aad }, msgKey, data);
		ret.signature = await subtle.sign(SignAlgo, sign.ecdsa.privateKey, await ret.signData());
		return ret;
	}

	private encodeEncryptedKeyIds(): Uint8Array {
		const nkeys = this.encryptedKey.length;
		const encrKeysLen = 4 + nkeys * PubKeyIDLen;
		const encrKeys = new Uint8Array(encrKeysLen);
		new DataView(encrKeys.buffer).setUint32(0, nkeys, true);
		for (let i = 0; i < nkeys; ++i) {
			const [id] = this.encryptedKey[i];
			if (id.byteLength !== PubKeyIDLen) {
				throw new E2EEValidationError();
			}
			encrKeys.set(new Uint8Array(id), 4 + i * PubKeyIDLen);
		}
		return encrKeys;
	}

	private async buildAAD(): Promise<ArrayBuffer> {
		const versionBuf = new ArrayBuffer(4);
		new DataView(versionBuf).setUint32(0, this.version, true);
		const pubid = await getECPubkeyID(this.pubECDHE);
		const encrKeys = this.encodeEncryptedKeyIds();
		return concatArrayBuffers(versionBuf, pubid, encrKeys);
	}

	private async signData(): Promise<ArrayBuffer> {
		const pubid = await getECPubkeyID(this.pubECDHE);
		const encrKeys = this.encodeEncryptedKeyIds();
		const encrMsgLen = this.encryptedData.byteLength;
		const encrMsgLenBuf = new ArrayBuffer(4);
		new DataView(encrMsgLenBuf).setUint32(0, encrMsgLen, true);
		if (this.version === EncryptedP2PMessage.LEGACY_JSON_FORMAT_VERSION) {
			return concatArrayBuffers(this.iv, pubid, encrKeys, encrMsgLenBuf, this.encryptedData);
		}
		const versionBuf = new ArrayBuffer(4);
		new DataView(versionBuf).setUint32(0, this.version, true);
		return concatArrayBuffers(versionBuf, this.iv, pubid, encrKeys, encrMsgLenBuf, this.encryptedData);
	}

	public async verifyAndDecrypt(senderkey: PublicKeyMaterial, privkey: PrivateKeyMaterial): Promise<ArrayBuffer> {
		if (!senderkey || (await this.verify(senderkey)) === false) {
			throw new E2EEValidationError();
		}
		return this.decrypt(privkey);
	}

	public async verify(senderkey: PublicKeyMaterial): Promise<boolean> {
		if (!senderkey?.ecdsa) {
			return false;
		}
		try {
			return await getSubtle().verify(SignAlgo, senderkey.ecdsa, this.signature, await this.signData());
		} catch {
			return false;
		}
	}

	public async decrypt(privkey: PrivateKeyMaterial): Promise<ArrayBuffer> {
		const subtle = getSubtle();
		const ecdhKey = privkey.ecdh;
		const pubkeyID = await privkey.pubKeyID();
		const encrMsgKeyData = this.encryptedKey.find(([pkid]) => arrayBufferEqual(pkid, pubkeyID));
		if (typeof encrMsgKeyData === 'undefined') {
			throw new E2EEUnknownRecipient();
		}
		const encrMsgKey = encrMsgKeyData[1];
		const sharedKey = await EncryptedP2PMessage.deriveSharedKey(this.pubECDHE, ecdhKey.privateKey, 'unwrapKey', this.version);

		if (this.version === EncryptedP2PMessage.JSON_FORMAT_VERSION) {
			let msgKey: CryptoKey;
			try {
				msgKey = await subtle.unwrapKey(AESWrapKeyFormat, encrMsgKey, sharedKey, 'AES-KW', { name: 'AES-GCM', length: 256 }, false, [
					'decrypt'
				]);
			} catch (e) {
				if (isOperationError(e)) {
					throw new E2EEValidationError();
				}
				throw e;
			}
			try {
				const aad = await this.buildAAD();
				return await subtle.decrypt({ name: 'AES-GCM', iv: this.iv, additionalData: aad }, msgKey, this.encryptedData);
			} catch (e) {
				if (isOperationError(e)) {
					throw new E2EEValidationError();
				}
				throw e;
			}
		}

		if (this.version === EncryptedP2PMessage.LEGACY_JSON_FORMAT_VERSION) {
			const aesCTRInfos = { name: 'AES-CTR', counter: this.iv, length: 64 };
			let msgKey: CryptoKey;
			try {
				msgKey = await subtle.unwrapKey(AESWrapKeyFormat, encrMsgKey, sharedKey, 'AES-KW', aesCTRInfos, false, ['decrypt']);
			} catch (e) {
				if (isOperationError(e)) {
					throw new E2EEValidationError();
				}
				throw e;
			}
			return subtle.decrypt(aesCTRInfos, msgKey, this.encryptedData);
		}

		throw new E2EEInvalidJSONMessage();
	}

	public async jsonable(tob64 = true): Promise<EncryptedP2PMessageJSON> {
		const subtle = getSubtle();
		const encData = fencb64(tob64);
		const pubECDHEData = await subtle.exportKey('raw', this.pubECDHE);
		const encryptedKeyData: [B64Str, B64Str][] & [ArrayBuffer, ArrayBuffer][] = [];
		for (const [pubkeyID, encrKey] of this.encryptedKey) {
			encryptedKeyData.push([encData(pubkeyID), encData(encrKey)]);
		}
		return {
			signature: encData(this.signature),
			iv: encData(this.iv),
			pubECDHE: encData(pubECDHEData),
			encryptedKey: encryptedKeyData,
			encryptedData: encData(this.encryptedData),
			version: this.version
		};
	}

	static async fromJsonable(data: any, fromb64 = true): Promise<EncryptedP2PMessage> {
		if (!isEncryptedP2PMessageJSON(data, fromb64)) {
			throw new E2EEInvalidJSONMessage();
		}
		if (data.version !== EncryptedP2PMessage.LEGACY_JSON_FORMAT_VERSION && data.version !== EncryptedP2PMessage.JSON_FORMAT_VERSION) {
			throw new E2EEInvalidJSONMessage();
		}
		const subtle = getSubtle();
		const decData = fdecb64(fromb64);
		const ret = new EncryptedP2PMessage();
		ret.version = data.version;
		ret.signature = decData(data.signature as string);
		ret.iv = new Uint8Array(decData(data.iv as string));
		const expectedIvLen = data.version === EncryptedP2PMessage.LEGACY_JSON_FORMAT_VERSION ? AESCTRIVLen : AESGCMIVLen;
		if (ret.iv.byteLength !== expectedIvLen) {
			throw new E2EEInvalidJSONMessage();
		}
		ret.encryptedData = decData(data.encryptedData as string);
		ret.encryptedKey = [];
		for (const [pubkeyID, encrKey] of data.encryptedKey) {
			const decodedId = decData(pubkeyID as string);
			if (decodedId.byteLength !== PubKeyIDLen) {
				throw new E2EEInvalidJSONMessage();
			}
			ret.encryptedKey.push([decodedId, decData(encrKey as string)]);
		}
		const pubECDHEData = decData(data.pubECDHE as string);
		ret.pubECDHE = await subtle.importKey('raw', pubECDHEData, { name: 'ECDH', namedCurve: CurveName }, true, []);
		return ret;
	}
}

export async function getPublicKeys(keys: ApiPubKey[]): Promise<PublicKeyMaterial[]> {
	const publicKeyMaterials: PublicKeyMaterial[] = [];
	for (const key of keys) {
		const publicKeyMaterial = await PublicKeyMaterial.fromJsonable(key, true);
		publicKeyMaterials.push(publicKeyMaterial);
	}
	return publicKeyMaterials;
}

export class MessageCrypt {
	static async checkExistingKeys(userID: string): Promise<boolean> {
		const keyStore = await KeyStore.open();
		try {
			await keyStore.loadKey(`ecdh_${userID}`);
			await keyStore.loadKey(`ecdsa_${userID}`);
			return true;
		} catch (error) {
			if (error instanceof KeyStoreError) {
				return false;
			}
			throw error;
		} finally {
			await keyStore.close();
		}
	}

	static async initializeKeys(userID: string): Promise<PublicKeyMaterialJSON> {
		const keyStore = await KeyStore.open();
		let pubKeyMaterial: PublicKeyMaterialJSON;

		try {
			const [ecdhKey, ecdsaKey] = await Promise.all([keyStore.loadKey(`ecdh_${userID}`), keyStore.loadKey(`ecdsa_${userID}`)]);
			const existingKeyMaterial = new PrivateKeyMaterial(ecdhKey, ecdsaKey);
			pubKeyMaterial = await existingKeyMaterial.pubKey().jsonable(true);
		} catch (error) {
			if (error instanceof KeyStoreError) {
				const privateKeyMaterial = await PrivateKeyMaterial.create(true);
				await keyStore.saveKey(`ecdh_${userID}`, privateKeyMaterial.ecdh, true);
				await keyStore.saveKey(`ecdsa_${userID}`, privateKeyMaterial.ecdsa, true);
				pubKeyMaterial = await privateKeyMaterial.pubKey().jsonable(true);
			} else {
				throw error;
			}
		} finally {
			await keyStore.close();
		}

		return pubKeyMaterial;
	}

	static async encryptPrivateKeyWithPIN(userID: string, pin: string): Promise<string> {
		const keyStore = await KeyStore.open();
		try {
			const ecdhKey = await keyStore.loadKey(`ecdh_${userID}`);
			const ecdsaKey = await keyStore.loadKey(`ecdsa_${userID}`);
			const privateKeyMaterial = new PrivateKeyMaterial(ecdhKey, ecdsaKey);
			return privateKeyMaterial.encryptWithPIN(pin);
		} finally {
			await keyStore.close();
		}
	}

	static async decryptPrivateKeyWithPIN(encryptedKey: string, pin: string, userID: string): Promise<void> {
		const privateKeyMaterial = await PrivateKeyMaterial.decryptWithPIN(encryptedKey, pin);
		const keyStore = await KeyStore.open();
		try {
			await keyStore.saveKey(`ecdh_${userID}`, privateKeyMaterial.ecdh, true);
			await keyStore.saveKey(`ecdsa_${userID}`, privateKeyMaterial.ecdsa, true);
		} finally {
			await keyStore.close();
		}
	}

	static async encryptMessage(message: string, recipients: PublicKeyMaterial[], userID: string) {
		const keyStore = await KeyStore.open();

		try {
			const ecdhKey = await keyStore.loadKey(`ecdh_${userID}`);
			const ecdsaKey = await keyStore.loadKey(`ecdsa_${userID}`);
			const privateKeyMaterial = new PrivateKeyMaterial(ecdhKey, ecdsaKey);

			const messageBuffer = new TextEncoder().encode(message);
			const uniqueRecipients: PublicKeyMaterial[] = [];
			const seenIds: ArrayBuffer[] = [];
			for (const recipient of [...recipients, privateKeyMaterial.pubKey()]) {
				const recipientId = await recipient.id();
				if (!seenIds.some((existing) => arrayBufferEqual(existing, recipientId))) {
					seenIds.push(recipientId);
					uniqueRecipients.push(recipient);
				}
			}
			const encryptedMessage = await EncryptedP2PMessage.encrypt(messageBuffer, privateKeyMaterial, uniqueRecipients);
			const encryptedJson = await encryptedMessage.jsonable();
			return btoa(JSON.stringify(encryptedJson));
		} finally {
			await keyStore.close();
		}
	}

	private static async decryptMessageWithPrivateKey(
		encryptedString: string,
		userID: string,
		privateKeyMaterial: PrivateKeyMaterial,
		senderPublicKey?: PublicKeyMaterial,
		senderID?: string
	): Promise<string> {
		const encryptedJson = JSON.parse(atob(encryptedString));
		const encryptedMessage = await EncryptedP2PMessage.fromJsonable(encryptedJson);
		const verifyKey = senderPublicKey ?? (senderID === userID ? privateKeyMaterial.pubKey() : undefined);
		if (!verifyKey) {
			throw new E2EEValidationError();
		}
		const decryptedBuffer = await encryptedMessage.verifyAndDecrypt(verifyKey, privateKeyMaterial);
		return new TextDecoder().decode(decryptedBuffer);
	}

	static async decryptMessage(encryptedString: string, userID: string, senderPublicKey?: PublicKeyMaterial, senderID?: string): Promise<string> {
		const keyStore = await KeyStore.open();
		try {
			const ecdhKey = await keyStore.loadKey(`ecdh_${userID}`);
			const ecdsaKey = await keyStore.loadKey(`ecdsa_${userID}`);
			const privateKeyMaterial = new PrivateKeyMaterial(ecdhKey, ecdsaKey);
			return await MessageCrypt.decryptMessageWithPrivateKey(encryptedString, userID, privateKeyMaterial, senderPublicKey, senderID);
		} finally {
			await keyStore.close();
		}
	}

	static async mapE2EEcontent(
		t: string | null,
		userId: string,
		lock = false,
		senderPublicKey?: PublicKeyMaterial,
		senderId?: string
	): Promise<string> {
		let content = '';
		if (t) {
			try {
				content = await MessageCrypt.decryptMessage(t, userId, senderPublicKey, senderId);
			} catch (error) {
				if (error instanceof E2EEValidationError || error instanceof E2EEUnknownRecipient) {
					return '🔒';
				}
				content = lock ? '🔒' : t;
			}
		}
		return content;
	}

	static async decryptMessageWithKeyStore(
		encryptedString: string,
		userID: string,
		keyStore: KeyStore,
		senderPublicKey?: PublicKeyMaterial,
		senderID?: string
	): Promise<string> {
		try {
			const ecdhKey = await keyStore.loadKey(`ecdh_${userID}`);
			const ecdsaKey = await keyStore.loadKey(`ecdsa_${userID}`);
			const privateKeyMaterial = new PrivateKeyMaterial(ecdhKey, ecdsaKey);
			return await MessageCrypt.decryptMessageWithPrivateKey(encryptedString, userID, privateKeyMaterial, senderPublicKey, senderID);
		} catch {
			return '🔒';
		}
	}

	static async processBatch(
		messages: IMessageWithUser[],
		userId: string,
		keyStore: KeyStore,
		senderPublicKeys?: Map<string, PublicKeyMaterial>,
		privateKeyMaterial?: PrivateKeyMaterial
	): Promise<IMessageWithUser[]> {
		return Promise.all(
			messages.map(async (item) => {
				if (item.content?.e2ee && item.content?.t) {
					const senderKey = item.sender_id ? senderPublicKeys?.get(item.sender_id) : undefined;
					let decryptedContent = '🔒';
					try {
						decryptedContent = privateKeyMaterial
							? await MessageCrypt.decryptMessageWithPrivateKey(item.content.t, userId, privateKeyMaterial, senderKey, item.sender_id)
							: await MessageCrypt.decryptMessageWithKeyStore(item.content.t, userId, keyStore, senderKey, item.sender_id);
					} catch {
						decryptedContent = '🔒';
					}
					return {
						...item,
						content: {
							...(item.content as object),
							t: decryptedContent
						}
					} as IMessageWithUser;
				}
				return item;
			})
		);
	}

	static async decryptMessages(
		messages: IMessageWithUser[],
		userId: string,
		senderPublicKeys?: Map<string, PublicKeyMaterial>
	): Promise<IMessageWithUser[]> {
		if (!messages.some((item) => Boolean(item.content?.e2ee && item.content?.t))) {
			return messages;
		}
		const keyStore = await KeyStore.open();
		try {
			let privateKeyMaterial: PrivateKeyMaterial | undefined;
			try {
				const [ecdhKey, ecdsaKey] = await Promise.all([keyStore.loadKey(`ecdh_${userId}`), keyStore.loadKey(`ecdsa_${userId}`)]);
				privateKeyMaterial = new PrivateKeyMaterial(ecdhKey, ecdsaKey);
			} catch (error) {
				if (error instanceof KeyStoreError) {
					return messages.map((item) =>
						item.content?.e2ee && item.content?.t
							? ({
									...item,
									content: {
										...(item.content as object),
										t: '🔒'
									}
								} as IMessageWithUser)
							: item
					);
				}
				throw error;
			}
			const batchSize = 10;
			const results: IMessageWithUser[] = [];
			for (let i = 0; i < messages.length; i += batchSize) {
				const batch = messages.slice(i, i + batchSize);
				const processedBatch = await MessageCrypt.processBatch(batch, userId, keyStore, senderPublicKeys, privateKeyMaterial);
				results.push(...processedBatch);
			}
			return results;
		} finally {
			await keyStore.close();
		}
	}

	static async clearKeys(userID: string): Promise<void> {
		const keyStore = await KeyStore.open();
		try {
			await Promise.all([
				keyStore.deleteKey(`ecdh_${userID}`),
				keyStore.deleteKey(`ecdsa_${userID}`),
				keyStore.deleteKey(`ecdh_v2_${userID}`),
				keyStore.deleteKey(`ecdsa_v2_${userID}`)
			]);
		} finally {
			await keyStore.close();
		}
	}
}
