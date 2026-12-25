export const TENANT = '11111111-aaaa-4bbb-8ccc-000000000001';
export const CLIENT_ID = '22222222-aaaa-4bbb-8ccc-000000000002';
export const OBJECT_ID = '33333333-aaaa-4bbb-8ccc-000000000003';
export const SECRET = 'bon~secret';

export const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
