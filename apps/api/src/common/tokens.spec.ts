import { hashToken, newEditToken, shortId, tokenMatches } from './tokens.js';

describe('tokens', () => {
  it('matches only the token that made the hash', () => {
    const t = newEditToken();
    const h = hashToken(t);
    expect(tokenMatches(t, h)).toBe(true);
    expect(tokenMatches(newEditToken(), h)).toBe(false);
    expect(tokenMatches(undefined, h)).toBe(false);
  });

  it('makes short ids from an unambiguous alphabet', () => {
    const id = shortId();
    expect(id).toMatch(/^[2-9a-zA-Z]{10}$/);
    expect(id).not.toMatch(/[01lIoO]/);
  });
});
