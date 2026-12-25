// What can be heard, and with how much force.

export interface SimSoundEvent {
  type:
    | "move" | "rotate" | "spinready" | "hold" | "harddrop"
    | "lock" | "clear" | "spin" | "quad" | "pc"
    | "tank" | "danger" | "ko" | "finish" | "intro";
  combo: number;
  b2b: number;
  lines: number;
  amount: number;
  surge?: boolean;
}

export const cue = (type: SimSoundEvent["type"], amount = 0): SimSoundEvent => ({ type, combo: 0, b2b: 0, lines: 0, amount });
