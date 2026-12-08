/**
 * Every line of writing in the game lives here. All of it is original to this
 * fan project: fresh Dungeon AI announcements, dialogue and achievements.
 */

export const TITLE = {
  name: 'FLOOR ONE',
  tagline: 'An unofficial Dungeon Crawler Carl fan game',
  credit:
    'Based on the Dungeon Crawler Carl series by Matt Dinniman. This is a free, unofficial fan project. ' +
    'It is not affiliated with or endorsed by the author or his publishers. ' +
    'The rooms, encounters, dialogue, art and audio here are original to this adaptation.',
  premise:
    'You are Carl: barefoot, in boxers, and on an alien broadcast. Get yourself and Princess Donut to the ' +
    'down staircase before the floor collapses.',
};

export interface DialogueLine {
  speaker: 'Mordecai' | 'Donut' | 'Carl';
  text: string;
}

export const MORDECAI_INTRO: readonly DialogueLine[] = [
  {
    speaker: 'Mordecai',
    text: "Safe room. Nothing in here bites, me included. I'm Mordecai. I run the tutorial guild, such as it is.",
  },
  {
    speaker: 'Mordecai',
    text:
      'You want the stairs, the grate wants a maintenance pass, and the pass is hanging off the goblin foreman ' +
      'in the mailroom. East corridor. Follow the bell.',
  },
  {
    speaker: 'Mordecai',
    text:
      "He blocks while he's watching you. So let him charge, get out of the lane ({dodge}), and hit him while " +
      "he's winded. Your cat will hiss a beat before he goes. Trust the cat.",
  },
  {
    speaker: 'Donut',
    text: 'I am not "the cat". I am Princess Donut. But yes, Carl. Trust me.',
  },
  {
    speaker: 'Mordecai',
    text:
      'Or skip the boxing. Get him onto the striped sorting pad behind his counter and hit the console beside ' +
      'it. The press does the rest.',
  },
  {
    speaker: 'Mordecai',
    text: "Here. One healing biscuit. {eat} when it hurts. Now go. The floor's on a clock.",
  },
];

export const MORDECAI_REPEAT: readonly DialogueLine[] = [
  {
    speaker: 'Mordecai',
    text: 'East corridor, follow the bell. Dodge the charge and hit him winded, or stamp him on the pad. Go.',
  },
];

export const MORDECAI_AFTER: readonly DialogueLine[] = [
  {
    speaker: 'Mordecai',
    text: "You've got the pass? Then why are you in here? Grate. Stairs. Down. Take the princess with you.",
  },
];

export type AnnouncementId =
  | 'welcome'
  | 'readerDenied1'
  | 'readerDenied2'
  | 'readerDenied3'
  | 'mailroom'
  | 'foremanWakes'
  | 'blocked'
  | 'biscuitGiven'
  | 'biscuitEaten'
  | 'biscuitFull'
  | 'passTaken'
  | 'gateOpen'
  | 'warning60'
  | 'pressSelf'
  | 'pressEmpty';

export const ANNOUNCEMENTS: Record<AnnouncementId, string> = {
  welcome:
    'Welcome, Crawler! Floor One collapses in eight minutes. The stairs are right there. The pass is not. Enjoy the walk.',
  readerDenied1:
    'The reader says MAINTENANCE PASS REQUIRED. It has been saying that for nine hundred cycles. It will not blink first.',
  readerDenied2: 'Still locked. Persistence is not a credential.',
  readerDenied3: 'The reader has logged your enthusiasm. The grate has not moved.',
  mailroom:
    'Now entering the Goblin Mailroom, Sub-Basement Branch. Watch the sorting press run its test stamp. The pad it lands on is marked for your convenience.',
  foremanWakes:
    'New mob: Goblin Foreman, level 3. Wears the maintenance pass on a lanyard. Blocks with the clipboard. Charges with his whole heart.',
  blocked: 'Blocked! He guards while he is watching you. Punch him when he is winding up, winded, or seeing stars.',
  biscuitGiven: 'Item received: Healing Biscuit. Slightly stale. {eat} to eat it.',
  biscuitEaten: 'Biscuit consumed. The viewers at home could hear the crunch.',
  biscuitFull: 'You are at full health. The biscuit stays in your waistband. Do not ask where.',
  passTaken: 'Item acquired: Maintenance Pass. It opens one grate. It is also the nicest thing you own.',
  gateOpen: 'Access granted. The stairwell thanks you for your compliance. Mind the cat.',
  warning60: 'Sixty seconds to collapse! The ceiling would very much like to meet you.',
  pressSelf: 'The press is for outgoing mail, Crawler. You are not outgoing mail. Yet.',
  pressEmpty: 'Stamped: nothing. The pad was empty. The press charges for that anyway.',
};

export type AchievementId = 'fought' | 'stamped';

export interface AchievementText {
  title: string;
  body: string;
  reward: string;
}

/** One achievement per way of beating the foreman. */
export const ACHIEVEMENTS: Record<AchievementId, AchievementText> = {
  fought: {
    title: 'Hand-Cancelled',
    body: 'You settled a workplace dispute with bare knuckles and no shoes. Goblin HR has been notified and is hiding under a desk.',
    reward: 'Reward: one maintenance pass, slightly sweaty.',
  },
  stamped: {
    title: 'Insufficient Postage',
    body: 'You stamped a goblin RETURN TO SENDER and the system actually sent him. Nobody is sure where "sender" is.',
    reward: 'Reward: one maintenance pass, lightly inked.',
  },
};

export type BarkId =
  | 'start'
  | 'readerDenied'
  | 'mailroom'
  | 'firstHurt'
  | 'fought'
  | 'stamped'
  | 'passTaken'
  | 'gateOpen'
  | 'threshold';

/** Donut's speech bubbles. */
export const BARKS: Record<BarkId, string> = {
  start: 'Carl. The grate is locked. The glowing doorway is not. Use your eyes.',
  readerDenied: 'It wants a pass, Carl. Glaring at it is not a pass.',
  mailroom: 'He smells like wet stamps. I will hiss before he runs at you. You are welcome.',
  firstHurt: 'I HISSED. That was the warning. That was the entire point of the hiss!',
  fought: 'Adequate. Now pick up the card before something eats it.',
  stamped: 'He has been POSTED, Carl. I want one of those machines.',
  passTaken: 'Good. Back to the green light. Try to keep up.',
  gateOpen: 'Finally. Stairs. After me. Well. Beside me.',
  threshold: 'I was right behind you the entire time.',
};

/** Lines that name a control say it the way this player presses it. */
const CONTROL_WORDS = {
  keyboard: { dodge: 'Shift', eat: 'Press H' },
  touch: { dodge: 'DODGE', eat: 'Tap EAT' },
} as const;

export function withControls(text: string, touch: boolean): string {
  const words = touch ? CONTROL_WORDS.touch : CONTROL_WORDS.keyboard;
  return text.replace(/\{(dodge|eat)\}/g, (_, key: 'dodge' | 'eat') => words[key]);
}

export const OBJECTIVES = {
  talk: 'Find a way past the stairwell grate. Try the lit doorway: the Tutorial Guild.',
  getPass: 'Get the maintenance pass from the goblin foreman. East corridor, follow the bell.',
  fight: 'Beat the foreman: dodge his charge and punch him winded, or stamp him on the sorting pad.',
  takePass: 'Pick up the maintenance pass.',
  openGate: 'Go back to the landing (green light) and swipe the pass at the stairwell grate.',
  descend: 'Take the stairs down with Donut before the floor collapses.',
  done: 'Floor One cleared.',
};

export const LOSS_TEXT = {
  charge: "Flattened by the Goblin Foreman's charge.",
  press: 'Stamped by your own sorting press. Return to sender.',
  time: 'The floor collapsed before you and Donut reached the stairs.',
};

export const PROMPTS = {
  talk: 'Talk to Mordecai',
  take: 'Take maintenance pass',
  readerNoPass: 'Try the card reader',
  readerPass: 'Swipe maintenance pass',
  consoleReady: 'Run the sorting press',
  consoleNow: 'STAMP HIM NOW',
  consoleBusy: 'Press re-inking…',
};
