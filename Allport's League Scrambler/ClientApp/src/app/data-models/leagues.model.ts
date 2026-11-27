import { LeagueFormat } from './league-format';

export interface Leagues {
    id: number;
    leagueName: string;
    eventTypeId?: number;
    isActive?: boolean;
    format?: LeagueFormat;
    eventDate?: string;
    eventTimeZone?: string;
    season?: string;
    canManageTournament?: boolean;
    canViewTournamentRounds?: boolean;
}
