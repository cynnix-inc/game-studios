import { playerInitials } from '../playerInitials';

describe('playerInitials', () => {
  test('first and last initial, or two letters of a one-word name', () => {
    expect(playerInitials('Neil G')).toBe('NG');
    expect(playerInitials('Ana de la Cruz')).toBe('AC');
    expect(playerInitials('SudokuShark')).toBe('SU');
    expect(playerInitials('  neil ')).toBe('NE');
    expect(playerInitials('Q')).toBe('Q');
  });

  test('never cuts an emoji in half', () => {
    expect(playerInitials('🦊 Fox')).toBe('🦊F');
    expect(playerInitials('🦊🐢')).toBe('🦊🐢');
  });

  test('has something to draw when there is no name', () => {
    expect(playerInitials('   ')).toBe('??');
  });
});
