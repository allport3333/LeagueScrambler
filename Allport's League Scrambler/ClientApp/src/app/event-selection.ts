import { Router } from '@angular/router';
import { Leagues } from './data-models/leagues.model';
import { LeagueFormat } from './data-models/league-format';
import { calendarDayInZone, easternTimeZone } from './league-time';

export function isActiveLandingEvent(event: Leagues, now: Date): boolean {
    if (event.isActive === false) return false;
    if (event.eventTypeId === 1) return true;
    return event.eventTypeId === 2 && !!event.eventDate &&
        (event.canManageTournament === true || event.canViewTournamentRounds === true) &&
        event.eventDate >= calendarDayInZone(now, event.eventTimeZone || easternTimeZone);
}

export function isHistoricalEvent(event: Leagues, now: Date): boolean {
    if (event.eventTypeId !== 2) return event.isActive === false;
    if (!event.eventDate) return true;
    const cutoff = new Date(calendarDayInZone(now, event.eventTimeZone || easternTimeZone) + 'T00:00:00Z');
    cutoff.setUTCDate(cutoff.getUTCDate() - 30);
    return event.eventDate < cutoff.toISOString().slice(0, 10);
}

export function eventDestination(router: Router, event: Leagues) {
    const id = event.id;
    if (event.eventTypeId === 1 && event.format === LeagueFormat.RotatingPairs) return router.createUrlTree(['/rotating-pairs', id, 'schedule']);
    if (event.eventTypeId === 1 && (event.format === LeagueFormat.KingQueenOnly || event.format === LeagueFormat.IndividualLadder))
        return router.createUrlTree(['/'], {queryParams: {leagueId: id}});
    if (event.eventTypeId !== 2) return router.createUrlTree(['/league-dashboard'], {queryParams: {leagueId: id}});
    if (event.canManageTournament) return router.createUrlTree(['/tournament', id]);
    if (event.canViewTournamentRounds) return router.createUrlTree(['/tournament', id, 'rounds']);
    return router.createUrlTree(['/standings'], {queryParams: {leagueId: id, tournament: 1}});
}
