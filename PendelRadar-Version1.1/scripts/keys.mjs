import { generateKeyPairSync, randomBytes } from 'node:crypto';
const { publicKey, privateKey } = generateKeyPairSync('ec', {namedCurve:'prime256v1'});
const p=publicKey.export({format:'jwk'}), s=privateKey.export({format:'jwk'});
const raw=Buffer.concat([Buffer.from([4]),Buffer.from(p.x,'base64url'),Buffer.from(p.y,'base64url')]);
console.log('ACCESS_TOKEN='+randomBytes(32).toString('base64url'));
console.log('VAPID_PUBLIC_KEY='+raw.toString('base64url'));
console.log('VAPID_PRIVATE_KEY='+s.d);
console.log('Diese Werte privat speichern. Keine Schlüssel in Git oder Chat posten.');
