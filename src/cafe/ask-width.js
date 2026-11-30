// How wide Ask's icon is in the row under the dial-in column, beside Settings,
// Shots and Sleep (docs/cafe/DESIGN.md, "Ask"). No browser global is touched:
// ask-dialog.js measures the row and the words and sets the width.

/** Ask's width where a language's words need the whole row but it. */
export const ASK_NARROW_PX = 44;

/** Ask's width where the words leave room: that of the dial-in's + and − buttons. */
export const ASK_WIDE_PX = 58;

/**
 * The size each word must keep beside Ask, in px. A px over the 14 the page
 * holds every fitted label to: Streamline's fit measures on a canvas, where
 * Linux draws a word a few hundredths wider than a Mac does.
 */
export const WORD_FLOOR_PX = 15;

/**
 * The width a word's button needs for Streamline's fit to give the word
 * `WORD_FLOOR_PX`. The fit predicts a size from the word's width at its CSS
 * size and rounds it down, so the prediction must reach the floor as well as
 * the word fit at it. Widths are as the fit measures them, in whole px;
 * `chrome` is the button's border and the fit's 8 px inset.
 *
 * @param {{ atStart: number, atFloor: number, start: number, chrome: number }} word
 */
export function wordButtonWidth({ atStart, atFloor, start, chrome }) {
    return Math.max(Math.ceil(atStart * WORD_FLOOR_PX / start), atFloor) + chrome;
}

/**
 * Ask's width in px: `ASK_WIDE_PX` where the three words keep
 * `WORD_FLOOR_PX` beside it; otherwise what they leave, and never under
 * `ASK_NARROW_PX`.
 *
 * @param {{ row: number, gap: number, needed: number[] }} widths the row's
 *   width, the gap between its four buttons, and the width each word's
 *   button needs to hold its word at `WORD_FLOOR_PX`
 */
export function askWidth({ row, gap, needed }) {
    const left = row - 3 * gap - 3 * Math.max(0, ...needed);
    return Math.floor(Math.max(ASK_NARROW_PX, Math.min(ASK_WIDE_PX, left)));
}
