import { createSign, generateKeyPairSync, randomBytes } from 'node:crypto'

// A SAML service provider only needs a self-signed certificate: the IdP trusts
// the key it was registered with, not a certificate authority. Node can create
// the key pair but not the certificate, so the certificate is DER-encoded here.

const SHA256_WITH_RSA = '1.2.840.113549.1.1.11'
const COMMON_NAME = '2.5.4.3'
const RSA_KEY_BITS = 3072

const encodeLength = (length: number): Buffer => {
  if (length < 0x80) {
    return Buffer.from([length])
  }

  const bytes: number[] = []
  for (let rest = length; rest > 0; rest = Math.floor(rest / 256)) {
    bytes.unshift(rest % 256)
  }

  return Buffer.from([0x80 | bytes.length, ...bytes])
}

const tlv = (tag: number, content: Buffer): Buffer => Buffer.concat([Buffer.from([tag]), encodeLength(content.length), content])

const sequence = (...items: Buffer[]): Buffer => tlv(0x30, Buffer.concat(items))

const set = (...items: Buffer[]): Buffer => tlv(0x31, Buffer.concat(items))

const explicitTag = (tagNumber: number, content: Buffer): Buffer => tlv(0xa0 + tagNumber, content)

const positiveInteger = (value: Buffer): Buffer => {
  let bytes = value
  while (bytes.length > 1 && bytes[0] === 0 && (bytes[1]! & 0x80) === 0) {
    bytes = bytes.subarray(1)
  }

  return tlv(0x02, (bytes[0]! & 0x80) !== 0 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes)
}

const objectIdentifier = (dotted: string): Buffer => {
  const [first = 0, second = 0, ...rest] = dotted.split('.').map(Number)
  const bytes = [first * 40 + second]
  for (const part of rest) {
    const group = [part % 128]
    for (let value = Math.floor(part / 128); value > 0; value = Math.floor(value / 128)) {
      group.unshift((value % 128) | 0x80)
    }
    bytes.push(...group)
  }

  return tlv(0x06, Buffer.from(bytes))
}

const NULL = Buffer.from([0x05, 0x00])

// RFC 5280: UTCTime until 2049, GeneralizedTime from 2050.
const time = (date: Date): Buffer => {
  const iso = date.toISOString().replace(/[-:T]/g, '').slice(0, 14)
  return date.getUTCFullYear() < 2050
    ? tlv(0x17, Buffer.from(`${iso.slice(2)}Z`, 'ascii'))
    : tlv(0x18, Buffer.from(`${iso}Z`, 'ascii'))
}

const distinguishedName = (commonName: string): Buffer =>
  sequence(set(sequence(objectIdentifier(COMMON_NAME), tlv(0x0c, Buffer.from(commonName, 'utf8')))))

const toPem = (label: string, der: Buffer): string =>
  `-----BEGIN ${label}-----\n${der.toString('base64').replace(/.{64}/g, '$&\n').replace(/\n$/, '')}\n-----END ${label}-----\n`

export interface GeneratedKeyPair {
  privateKeyPem: string
  certificatePem: string
}

export const generateSelfSignedCertificate = (
  commonName: string,
  validDays: number,
  now: Date = new Date(),
): GeneratedKeyPair => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: RSA_KEY_BITS })
  const algorithm = sequence(objectIdentifier(SHA256_WITH_RSA), NULL)
  const name = distinguishedName(commonName)
  const notBefore = new Date(now.getTime() - 60 * 1000)
  const notAfter = new Date(now.getTime() + validDays * 24 * 60 * 60 * 1000)

  const tbsCertificate = sequence(
    explicitTag(0, positiveInteger(Buffer.from([2]))), // X.509 v3
    positiveInteger(randomBytes(16)),
    algorithm,
    name,
    sequence(time(notBefore), time(notAfter)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
  )
  const signature = createSign('sha256').update(tbsCertificate).sign(privateKey)
  const certificate = sequence(tbsCertificate, algorithm, tlv(0x03, Buffer.concat([Buffer.from([0]), signature])))

  return {
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    certificatePem: toPem('CERTIFICATE', certificate),
  }
}
