import type { IMessageWithUser } from '../types';
import {
	E2EEInvalidJSONMessage,
	E2EEInvalidPrivKey,
	E2EEUnknownRecipient,
	E2EEValidationError,
	EncryptedP2PMessage,
	MessageCrypt,
	PrivateKeyMaterial,
	PublicKeyMaterial,
	pubkeyEqual
} from './e2ee';
import { KeyStore, KeyStoreError } from './keystore';
import { concatArrayBuffers } from './utils';

const memoryKeys = new Map<string, CryptoKeyPair>();

function createMemoryKeyStore(): KeyStore {
	return {
		db: {} as IDBDatabase,
		objectStoreName: 'keys',
		async saveKey(name: string, key: CryptoKeyPair, erase = false) {
			if (!erase && memoryKeys.has(name)) {
				throw new Error('key already exists');
			}
			memoryKeys.set(name, key);
			return null;
		},
		async loadKey(name: string) {
			const val = memoryKeys.get(name);
			if (!val) {
				throw new KeyStoreError('unknown key');
			}
			return val;
		},
		async deleteKey(name: string) {
			memoryKeys.delete(name);
		},
		async close() {
			return null;
		}
	} as unknown as KeyStore;
}

async function buildLegacyV1Message(
	plaintext: string,
	sender: PrivateKeyMaterial,
	recipients: PublicKeyMaterial[]
): Promise<Record<string, unknown>> {
	const subtle = globalThis.crypto.subtle;
	const iv = globalThis.crypto.getRandomValues(new Uint8Array(16));
	const msgKey = await subtle.generateKey({ name: 'AES-CTR', length: 128 }, true, ['encrypt']);
	const ecdheKey = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
	const encryptedKey: [ArrayBuffer, ArrayBuffer][] = [];

	for (const recipient of recipients) {
		const sharedECDH = await subtle.deriveBits({ name: 'ECDH', public: recipient.ecdh }, ecdheKey.privateKey, 32 * 8);
		const sharedHash = await subtle.digest('SHA-256', sharedECDH);
		const sharedKey = await subtle.importKey('raw', new DataView(sharedHash, 0, 16), { name: 'AES-KW' }, false, ['wrapKey']);
		const wrapped = await subtle.wrapKey('raw', msgKey, sharedKey, 'AES-KW');
		encryptedKey.push([await recipient.id(), wrapped]);
	}

	const encryptedData = await subtle.encrypt({ name: 'AES-CTR', counter: iv, length: 64 }, msgKey, new TextEncoder().encode(plaintext));
	const pubECDHEData = await subtle.exportKey('raw', ecdheKey.publicKey);
	const pubid = await subtle.digest('SHA-256', pubECDHEData);

	const encrKeys = new Uint8Array(4 + encryptedKey.length * 32);
	new DataView(encrKeys.buffer).setUint32(0, encryptedKey.length, true);
	encryptedKey.forEach(([id], i) => {
		encrKeys.set(new Uint8Array(id), 4 + i * 32);
	});
	const encrMsgLenBuf = new ArrayBuffer(4);
	new DataView(encrMsgLenBuf).setUint32(0, encryptedData.byteLength, true);
	const toSign = concatArrayBuffers(iv, pubid, encrKeys, encrMsgLenBuf, encryptedData);
	const signature = await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, sender.ecdsa.privateKey, toSign);

	const b64 = (buf: ArrayBuffer | Uint8Array) => Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString('base64');
	return {
		version: 1,
		signature: b64(signature),
		iv: b64(iv),
		pubECDHE: b64(pubECDHEData),
		encryptedKey: encryptedKey.map(([id, key]) => [b64(id), b64(key)]),
		encryptedData: b64(encryptedData)
	};
}

describe('e2ee', () => {
	let openSpy: jest.SpyInstance;

	beforeEach(() => {
		memoryKeys.clear();
		openSpy = jest.spyOn(KeyStore, 'open').mockImplementation(async () => createMemoryKeyStore());
	});

	afterEach(() => {
		openSpy.mockRestore();
	});

	it('imports PublicKeyMaterial from both base64 strings and protobuf Uint8Array', async () => {
		const priv = await PrivateKeyMaterial.create(true);
		const json = await priv.pubKey().jsonable(true);
		const fromB64 = await PublicKeyMaterial.fromJsonable(json, true);

		const encrRaw = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', priv.ecdh.publicKey));
		const signRaw = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', priv.ecdsa.publicKey));
		const fromBytes = await PublicKeyMaterial.fromJsonable({ encr: encrRaw, sign: signRaw }, true);

		expect(await pubkeyEqual(fromB64, priv.pubKey())).toBe(true);
		expect(await pubkeyEqual(fromBytes, priv.pubKey())).toBe(true);
	});

	it('honors exportable=false in PrivateKeyMaterial.fromJsonable and decryptWithPIN', async () => {
		const original = await PrivateKeyMaterial.create(true);
		const exported = await original.jsonable(true);

		const nonExtractable = await PrivateKeyMaterial.fromJsonable(exported, true, false);
		expect(nonExtractable.ecdh.privateKey.extractable).toBe(false);
		expect(nonExtractable.ecdsa.privateKey.extractable).toBe(false);
		expect(nonExtractable.ecdh.publicKey.extractable).toBe(true);
		expect(nonExtractable.ecdsa.publicKey.extractable).toBe(true);
		await expect(nonExtractable.jsonable(true)).rejects.toThrow();

		const extractable = await PrivateKeyMaterial.fromJsonable(exported, true, true);
		expect(extractable.ecdh.privateKey.extractable).toBe(true);
		expect(extractable.ecdsa.privateKey.extractable).toBe(true);

		const pinBackup = await original.encryptWithPIN('123456');
		const restored = await PrivateKeyMaterial.decryptWithPIN(pinBackup, '123456');
		expect(restored.ecdh.privateKey.extractable).toBe(false);
		expect(restored.ecdsa.privateKey.extractable).toBe(false);
		expect(await pubkeyEqual(restored.pubKey(), original.pubKey())).toBe(true);

		await expect(PrivateKeyMaterial.decryptWithPIN(pinBackup, '000000')).rejects.toThrow();
		await expect(PrivateKeyMaterial.decryptWithPIN(btoa('short'), '123456')).rejects.toThrow(E2EEInvalidPrivKey);
	});

	it('encrypts v2 messages with AES-GCM and enforces ECDSA sender verification', async () => {
		const alice = await PrivateKeyMaterial.create(true);
		const bob = await PrivateKeyMaterial.create(true);
		const mallory = await PrivateKeyMaterial.create(true);

		const encrypted = await EncryptedP2PMessage.encrypt(new TextEncoder().encode('hello secret bob'), alice, [bob.pubKey(), alice.pubKey()]);
		const serialized = await encrypted.jsonable(true);
		expect(serialized.version).toBe(EncryptedP2PMessage.JSON_FORMAT_VERSION);

		const parsed = await EncryptedP2PMessage.fromJsonable(serialized, true);
		expect(parsed.version).toBe(2);
		expect(parsed.iv.byteLength).toBe(12);

		const decryptedForBob = await parsed.verifyAndDecrypt(alice.pubKey(), bob);
		expect(new TextDecoder().decode(decryptedForBob)).toBe('hello secret bob');

		const decryptedForAlice = await parsed.verifyAndDecrypt(alice.pubKey(), alice);
		expect(new TextDecoder().decode(decryptedForAlice)).toBe('hello secret bob');

		await expect(parsed.verifyAndDecrypt(bob.pubKey(), bob)).rejects.toThrow(E2EEValidationError);
		await expect(parsed.verifyAndDecrypt(mallory.pubKey(), bob)).rejects.toThrow(E2EEValidationError);
		await expect(parsed.verifyAndDecrypt(alice.pubKey(), mallory)).rejects.toThrow(E2EEUnknownRecipient);

		const forgedByMallory = await EncryptedP2PMessage.encrypt(new TextEncoder().encode('forged'), mallory, [bob.pubKey()]);
		await expect(forgedByMallory.verifyAndDecrypt(alice.pubKey(), bob)).rejects.toThrow(E2EEValidationError);
	});

	it('rejects ciphertext bit-flips, recipient tampering, and version downgrade', async () => {
		const alice = await PrivateKeyMaterial.create(true);
		const bob = await PrivateKeyMaterial.create(true);

		const encrypted = await EncryptedP2PMessage.encrypt(new TextEncoder().encode('transfer 100 tokens'), alice, [bob.pubKey(), alice.pubKey()]);
		const json = await encrypted.jsonable(true);

		const tamperedCipher = await EncryptedP2PMessage.fromJsonable(json, true);
		new Uint8Array(tamperedCipher.encryptedData)[0] ^= 0xff;
		await expect(tamperedCipher.verifyAndDecrypt(alice.pubKey(), bob)).rejects.toThrow(E2EEValidationError);
		await expect(tamperedCipher.decrypt(bob)).rejects.toThrow(E2EEValidationError);

		const tamperedRecipients = await EncryptedP2PMessage.fromJsonable(json, true);
		tamperedRecipients.encryptedKey = [tamperedRecipients.encryptedKey[0]];
		await expect(tamperedRecipients.verifyAndDecrypt(alice.pubKey(), bob)).rejects.toThrow(E2EEValidationError);
		await expect(tamperedRecipients.decrypt(bob)).rejects.toThrow(E2EEValidationError);

		const downgraded = { ...json, version: 1 };
		await expect(EncryptedP2PMessage.fromJsonable(downgraded, true)).rejects.toThrow(E2EEInvalidJSONMessage);

		const unknownVersion = { ...json, version: 99 };
		await expect(EncryptedP2PMessage.fromJsonable(unknownVersion, true)).rejects.toThrow(E2EEInvalidJSONMessage);
	});

	it('verifies legacy v1 messages and rejects forged v1 payloads', async () => {
		const alice = await PrivateKeyMaterial.create(true);
		const bob = await PrivateKeyMaterial.create(true);
		const mallory = await PrivateKeyMaterial.create(true);

		const v1Json = await buildLegacyV1Message('legacy message', alice, [bob.pubKey(), alice.pubKey()]);
		const parsed = await EncryptedP2PMessage.fromJsonable(v1Json, true);
		expect(parsed.version).toBe(1);

		const decrypted = await parsed.verifyAndDecrypt(alice.pubKey(), bob);
		expect(new TextDecoder().decode(decrypted)).toBe('legacy message');

		await expect(parsed.verifyAndDecrypt(bob.pubKey(), bob)).rejects.toThrow(E2EEValidationError);
		await expect(parsed.verifyAndDecrypt(mallory.pubKey(), bob)).rejects.toThrow(E2EEValidationError);

		new Uint8Array(parsed.encryptedData)[0] ^= 0x01;
		await expect(parsed.verifyAndDecrypt(alice.pubKey(), bob)).rejects.toThrow(E2EEValidationError);
	});

	it('initializes, preserves, and clears IndexedDB keys under ecdh_/ecdsa_ names', async () => {
		expect(await MessageCrypt.checkExistingKeys('alice')).toBe(false);

		const firstPub = await MessageCrypt.initializeKeys('alice');
		expect(firstPub.encr).toBeTruthy();
		expect(firstPub.sign).toBeTruthy();
		expect(await MessageCrypt.checkExistingKeys('alice')).toBe(true);
		expect(memoryKeys.has('ecdh_alice')).toBe(true);
		expect(memoryKeys.has('ecdsa_alice')).toBe(true);

		const secondPub = await MessageCrypt.initializeKeys('alice');
		expect(secondPub).toEqual(firstPub);

		await MessageCrypt.clearKeys('alice');
		expect(await MessageCrypt.checkExistingKeys('alice')).toBe(false);
		expect(memoryKeys.has('ecdh_alice')).toBe(false);
		expect(memoryKeys.has('ecdsa_alice')).toBe(false);
	});

	it('verifies sender keys across MessageCrypt.decryptMessage, mapE2EEcontent, and decryptMessages', async () => {
		const alicePubJson = await MessageCrypt.initializeKeys('alice');
		const bobPubJson = await MessageCrypt.initializeKeys('bob');
		await MessageCrypt.initializeKeys('mallory');

		const alicePub = await PublicKeyMaterial.fromJsonable(alicePubJson, true);
		const bobPub = await PublicKeyMaterial.fromJsonable(bobPubJson, true);

		const ciphertext = await MessageCrypt.encryptMessage('hi bob', [bobPub], 'alice');
		const forgedCiphertext = await MessageCrypt.encryptMessage('fake alice', [bobPub], 'mallory');

		expect(await MessageCrypt.decryptMessage(ciphertext, 'bob', alicePub, 'alice')).toBe('hi bob');
		expect(await MessageCrypt.decryptMessage(ciphertext, 'alice', undefined, 'alice')).toBe('hi bob');
		await expect(MessageCrypt.decryptMessage(ciphertext, 'bob', undefined, 'alice')).rejects.toThrow(E2EEValidationError);
		await expect(MessageCrypt.decryptMessage(forgedCiphertext, 'bob', alicePub, 'alice')).rejects.toThrow(E2EEValidationError);

		expect(await MessageCrypt.mapE2EEcontent(ciphertext, 'bob', false, alicePub, 'alice')).toBe('hi bob');
		expect(await MessageCrypt.mapE2EEcontent(forgedCiphertext, 'bob', false, alicePub, 'alice')).toBe('🔒');
		expect(await MessageCrypt.mapE2EEcontent('plain pre-e2ee', 'bob', false, alicePub, 'alice')).toBe('plain pre-e2ee');
		expect(await MessageCrypt.mapE2EEcontent('plain pre-e2ee', 'bob', true, alicePub, 'alice')).toBe('🔒');

		const selfCiphertext = await MessageCrypt.encryptMessage('from bob to alice', [alicePub], 'bob');
		const messages = [
			{ id: '1', sender_id: 'alice', content: { t: ciphertext, e2ee: 1 } },
			{ id: '2', sender_id: 'bob', content: { t: selfCiphertext, e2ee: 1 } },
			{ id: '3', sender_id: 'alice', content: { t: forgedCiphertext, e2ee: 1 } },
			{ id: '4', sender_id: 'unknown', content: { t: ciphertext, e2ee: 1 } },
			{ id: '5', sender_id: 'alice', content: { t: 'unencrypted' } }
		] as unknown as IMessageWithUser[];

		const decrypted = await MessageCrypt.decryptMessages(messages, 'bob', new Map([['alice', alicePub]]));
		expect(decrypted.map((m) => m.content?.t)).toEqual(['hi bob', 'from bob to alice', '🔒', '🔒', 'unencrypted']);
	});
});
