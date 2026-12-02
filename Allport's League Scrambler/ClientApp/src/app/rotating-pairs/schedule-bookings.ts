import { View, Week } from './rotating-pairs';
import { wallTime } from '../league-time';

export interface CourtSelection { number: number; slot: string; ids: number[]; }
interface Booking { id: number; pairId: number; pair: string; date: string; slot: string; number: number; minutes: number; }

export function effectiveSplit(view:View,date:string) {
  return view.season.divisions.filter(d=>d.effective<=date).sort((a,b)=>b.effective.localeCompare(a.effective))[0];
}
export function separateDivisions(purpose:string,hasSplit:boolean) {
  return purpose==='Position' || purpose==='Split' || (hasSplit && purpose!=='Interdivision');
}
export function pairDivision(id:number,split:ReturnType<typeof effectiveSplit>) {
  const gold=split?.gold.includes(id),silver=split?.silver.includes(id);
  return gold===silver ? '' : gold ? 'Gold' : 'Silver';
}
export function divisionConflict(row:CourtSelection,purpose:string,split:ReturnType<typeof effectiveSplit>) {
  if (!separateDivisions(purpose,!!split)) return '';
  const divisions=new Set(row.ids.filter(Boolean).map(id=>pairDivision(id,split)));
  const location='Court '+row.number+' at '+wallTime(row.slot);
  if (divisions.has('')) return location+' has a pair without a confirmed division for this date.';
  return divisions.size>1 ? location+' mixes Gold and Silver. Choose pairs from one division or select an Interdivision round.' : '';
}

export function availabilityConflicts(rows: CourtSelection[], available: (id:number,slot:string)=>boolean, name:(id:number)=>string) {
  return rows.flatMap(row => row.ids.filter(id=>id && !available(id,row.slot)).map(id=>
    name(id)+' is unavailable at '+wallTime(row.slot)+' on court '+row.number+'.'));
}

export function sharedRoster(view: View) {
  const owners = new Map<number,string[]>();
  for (const p of view.season.pairs.filter(pair => pair.active)) {
    const source=view.season.importedRoster?.[p.id];
    for (const id of [p.first ?? source?.first,p.second ?? source?.second].filter(Boolean))
      owners.set(id,[...(owners.get(id) ?? []),p.name]);
  }
  return [...owners].filter(([,pairs]) => pairs.length > 1).map(([id,pairs]) =>
    ({ id, player:view.players.find(p => p.id === id)?.name ?? 'Player #'+id, pairs }));
}

// Instant feedback while editing. Every save and publication also validates the authoritative snapshot.
export class ScheduleBookings {
  private bookings: Booking[] = [];
  private sourceMembers: (Booking & { sourceName: string })[] = [];
  private duration: number;
  private names = new Map<number,string>();
  constructor(private view: View, private week: Week, selections: CourtSelection[], removed?: {date:string; slot:string; number:number}) {
    this.duration = week.sessionMinutes ?? view.season.settings.sessionMinutes ?? 90;
    for (const player of view.players) this.names.set(player.id, player.name);
    for (const other of view.season.weeks) {
      if (other.status === 'Cancelled') continue;
      const current = other.date === week.date;
      if (!current && Math.abs(Date.parse(other.date)-Date.parse(week.date)) > 86400000) continue;
      const rows = current ? selections : other.courts.map(c => ({slot:c.slot,number:c.number,ids:c.seats.map(s=>s.pairId)}));
      for (const row of rows) {
        if (!current && other.date === removed?.date && row.slot === removed.slot && row.number === removed.number) continue;
        const court = other.courts.find(c => c.number === row.number && c.slot === row.slot);
        for (const pairId of row.ids.filter(Boolean)) {
          const pair = view.season.pairs.find(p => p.id === pairId);
          const seat = court?.seats.find(s => s.pairId === pairId);
          const members = !current || court?.protected ? seat : pair;
          const source = court?.sourceSheet || current && !court?.protected ? view.season.importedRoster?.[pairId] : undefined;
          for (const position of ['first','second'] as const) {
            const id = members?.[position] ?? source?.[position];
            const entry = {id,pairId,pair:seat?.name ?? pair?.name,date:other.date,slot:row.slot,number:row.number,
              minutes:other.sessionMinutes ?? view.season.settings.sessionMinutes ?? 90};
            if (id) this.bookings.push(entry);
            const sourceName = view.season.importedRoster?.[pairId]?.[position === 'first' ? 'firstName' : 'secondName']?.trim();
            if (sourceName) this.sourceMembers.push({...entry,sourceName});
          }
        }
      }
    }
  }
  private overlaps(date:string,slot:string,minutes:number,b:Booking) {
    if (!slot || !b.slot) return date === b.date;
    const start = Date.parse(date+'T'+slot+':00Z'), other = Date.parse(b.date+'T'+b.slot+':00Z');
    return start < other+b.minutes*60000 && other < start+minutes*60000;
  }
  private description(b:Booking) {
    return (this.names.get(b.id) ?? 'Player #'+b.id)+' is scheduled with '+b.pair+' on '+b.date+' at '+(wallTime(b.slot) || 'an unconfirmed time')+' (court '+b.number+')';
  }
  conflicts() {
    const warnings = new Set<string>();
    for (const [index,b] of this.bookings.entries()) {
      for (const prior of this.bookings.slice(0,index).filter(a => a.id === b.id && (a.date === this.week.date || b.date === this.week.date)))
        if (this.overlaps(b.date,b.slot,b.minutes,prior))
          warnings.add(this.description(prior)+'. '+b.pair+' on court '+b.number+' at '+wallTime(b.slot)+' needs a different time.');
    }
    return [...warnings];
  }
  identityReview() {
    const warnings = new Set<string>();
    for (const [index,member] of this.sourceMembers.entries()) {
      for (const other of this.sourceMembers.slice(0,index)) {
        if (member.pairId === other.pairId || member.id && other.id ||
            member.date !== this.week.date && other.date !== this.week.date ||
            member.sourceName.toLowerCase() !== other.sourceName.toLowerCase()) continue;
        if (this.overlaps(member.date,member.slot,member.minutes,other)) {
          warnings.add(member.sourceName+' appears on '+other.pair+' ('+wallTime(other.slot)+') and '+member.pair+' ('+wallTime(member.slot)+
            '). Confirm whether these overlapping assignments involve the same person.');
        }
      }
    }
    return [...warnings];
  }
  unavailableTimes(pairId:number,slots:string[]) {
    const p = this.view.season.pairs.find(p => p.id === pairId);
    const source=this.view.season.importedRoster?.[pairId];
    return slots.map(slot => this.bookings.find(b => b.pairId !== pairId && (b.id === (p?.first ?? source?.first) || b.id === (p?.second ?? source?.second)) &&
      this.overlaps(this.week.date,slot,this.duration,b))).filter(Boolean).map(b => this.description(b));
  }
}
