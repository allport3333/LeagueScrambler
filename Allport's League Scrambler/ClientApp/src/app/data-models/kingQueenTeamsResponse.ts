import { KingQueenTeamWithPlayers } from "./KingQueenTeamWithPlayers.model";
import { Player } from "./player.model";

export interface KingQueenTeamsResponse {
    priorities?: DrawPriorities;
    kingQueenTeams: KingQueenTeamWithPlayers[];
    byePlayers: Player[];
}

export interface DrawPriorities {
    mode: 'balanced' | 'random';
    source: 'stored' | 'standings' | 'manual' | 'stored with edits' | 'standings with edits' | 'unknown';
    selectedTop: number[];
    selectedLow: number[];
    retainedTop: number[];
    demotedTop: number[];
}
