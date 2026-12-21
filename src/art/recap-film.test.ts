import { describe, expect, it } from 'vitest';
import { FILM_MS, filmScale, recapFilm } from './recap-film.js';

const lit = (rows: readonly string[]) => rows.join('').replace(/ /g, '').length;

describe('recapFilm', () => {
  it('fills the requested box of cells', () => {
    const bitmap = recapFilm('248', 60, 9, 0);
    expect(bitmap.rows).toHaveLength(36);
    expect(bitmap.rows.every((row) => row.length === 120)).toBe(true);
  });

  it('holds still once the film has run', () => {
    expect(recapFilm('248', 60, 9, FILM_MS).rows).toEqual(
      recapFilm('248', 60, 9, FILM_MS * 3).rows,
    );
  });

  it('settles every particle into the digits', () => {
    const scale = filmScale('7', 60, 9);
    const digitSeven = 7;
    expect(lit(recapFilm('7', 60, 9, FILM_MS).rows)).toBe(digitSeven * scale * scale);
  });

  it('draws only dust when the number does not fit', () => {
    expect(filmScale('123456789', 10, 2)).toBe(0);
    expect(() => recapFilm('123456789', 10, 2, 0)).not.toThrow();
  });
});
