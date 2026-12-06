export interface Pair {
  id: number;
  name: string;
  first: number;
  second: number;
  active: boolean;
}
export interface Player {
  id: number;
  name: string;
  male: boolean;
}
export interface Settings {
  courts: number;
  slots: string[];
  seedingWeeks: number;
  sessionMinutes?: number;
  target: number;
  signIn: boolean;
  substitutes: boolean;
  reportAvailability: boolean;
  starts: string;
  ends: string;
  guidelines: string;
}
export interface Seat {
  pairId: number;
  first: number;
  second: number;
  division: string;
  name: string;
}
export interface Game {
  kind: string;
  left: number | null;
  right: number | null;
  awards?: Record<number, { points: number; won: boolean | null }>;
}
export interface Court {
  playoffStage?: number;
  playoffTier?: number;
  generated?: boolean;
  scheduleColumn?: boolean;
  draftPositions?: number[];
  sourceSheet?: string;
  hasResults: boolean;
  number: number;
  slot: string;
  seats: Seat[];
  games: (Game | null)[];
  protected: boolean;
  unlinkedAttendance?: Record<string,number[]>;
  attendanceMembers?: Record<string,number>;
  missedGames?: Record<number, number[]>;
  replacements: { original: number; player: number; fromGame: number; throughGame: number; reason: string; split: boolean }[];
}
export interface PlayoffRound {date:string; slots:string[]; byes:number; advance:number; wildcards:number}
export interface PlayoffFormat {division:string; seeds:number[]; rounds:PlayoffRound[]; tieBreaker:string; wildcardOrder:string; byeOrder:string; tiered?:boolean}
export interface PlayoffDivision {
  fieldRulings?:Record<number,{entrants:number[];calculatedEntrants:number[];byes:number[];calculatedByes:number[]}>;
  generationIssue?:string;
  format:PlayoffFormat;
  generated:number;
  published:number;
  seasonRanks:Record<number,number>;
  seedPoints:Record<number,number>;
  seasonWins?:Record<number,number>;
  defaultSeeds?:number[];
  manualSeedPositions?:Record<number,number>;
}
export interface PlayoffSeedPosition {division:string;rank:number;seed:number}
export interface PlayoffRedraw {
  previousRevision?:number;
  currentRevision:number;
  changes:{id:number;previous?:PlayoffSeedPosition;current?:PlayoffSeedPosition}[];
  courts:number;
}
export interface PlayoffPlace {id:number;points:number;wins:number;losses:number;games:number;rank?:number;tied:boolean}
export interface PlayoffResult {stage:number;entrants:number[];byes:number[];automatic:number[];wildcards:number[];eliminated:number[];
  placements:number[];ties:{key:string;ids:number[]}[];ready:boolean;courts:{number:number;slot:string;complete:boolean;places:PlayoffPlace[];tier?:number}[]}
export interface Week {
  bracket?:PlayoffDivision[]; playoffRoot?:string;
  previouslyPublished?: boolean;
  schedulingStep?: number;
  sessionMinutes?: number;
  step: number;
  date: string;
  purpose: string;
  status: string;
  courts: Court[];
  availability: Record<number, string[]>;
  openCourts?: Record<string, number[]>;
  target: number;
}
export interface Rotation {
  left: number[];
  right: number[];
}
export interface Standing {
  id: number;
  name: string;
  rank: number;
  divisionRank?: number;
  tie: string;
  division: string;
  points: number;
  wins: number;
  losses: number;
  average: number;
  winPercent: number;
  games: number;
  sessionAverage: number;
  best: number;
  history: {
    date: string;
    court: number;
    scheduleColumn?: boolean;
    pointsSource?: string;
    outcomeSource?: string;
    slot: string;
    games: number;
    points: number;
    wins: number;
    losses: number;
  }[];
}
export interface View {
  stalePlayoffDrafts?:string[];
  synchronizablePlayoffs?:string[];
  republishablePlayoffs?:string[];
  playoffSeedStandings?:Record<string,{id:number;division:string;points:number;wins:number;divisionRank:number}[]>;
  playoffDefaults?:Record<string,PlayoffFormat[]>;
  playoffs?:Record<string,Record<string,PlayoffResult[]>>;
  isActive: boolean;
  viewerId: number;
  nextCalendarWeek?: { date: string; purpose: string };
  calendar?: { date: string; purpose: string }[];
  attendance: Record<string, number[]>;
  ownPairs: number[];
  playDay: string;
  revision: number;
  canManage: boolean;
  leagueName: string;
  players: Player[];
  played: number | null;
  season: {
    importedRoster?: Record<number,{firstName: string; secondName: string; first: number; second: number}>;
    settings: Settings;
    pairs: Pair[];
    weeks: Week[];
    divisions: { effective: string; gold: number[]; silver: number[] }[];
  };
  standings: Standing[];
  seeding: Standing[];
  completedSeedingDates: string[];
  cards: { date: string; number: number; slot: string; rotations: Rotation[] }[];
  audit: { revision: number; action: string; reason: string; actorId: number; changedUtc: string }[];
}
export const blankPair = (): Pair => ({ id: 0, name: '', first: null, second: null, active: true });
export const blankGame = (): Game => ({ kind: 'Ordinary', left: null, right: null });
export const courtKey = (c: Court) => c.slot + '/' + c.number;
