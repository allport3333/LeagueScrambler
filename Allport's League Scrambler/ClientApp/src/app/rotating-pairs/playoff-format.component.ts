import {Component, EventEmitter, Input, Output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {PlayoffFormat, View} from './rotating-pairs';

export function stageName(index:number,length:number) {
  return index===length-1?'Championship':index===0?'Opening round':index===length-2?'Semifinals':'Round '+(index+1);
}
export function stageSize(format:PlayoffFormat, stage:number) {
  let field=format.seeds.length;
  for(let i=0;i<stage;i++){
    const r=format.rounds[i];
    field=(field-r.byes)/4*r.advance+r.wildcards+r.byes;
  }
  const r=format.rounds[stage],courts=(field-r.byes)/4;
  return {field,courts,next:courts*r.advance+r.wildcards+r.byes};
}
@Component({selector:'app-playoff-format',imports:[FormsModule],templateUrl:'./playoff-format.component.html',styleUrl:'./playoff.component.css'})
export class PlayoffFormatComponent {
  @Input() formats:PlayoffFormat[]=[];
  @Input() view:View;
  @Input() seedsOnly=false;
  @Input() locked=false;
  @Input() firstEditableStage=0;
  @Output() changed=new EventEmitter<void>();
  title=stageName;size=stageSize;trimTime=(t:string)=>t.trim();
  player(id:number){return this.view.season.pairs.find(p=>p.id===id)?.name;}
  get standings(){return this.view.playoffSeedStandings?.[this.formats[0]?.rounds[0]?.date] ?? [];}
  points(id:number){
    const bracket=this.view.season.weeks.find(w=>w.date===this.formats[0]?.rounds[0]?.date)?.bracket;
    return bracket?.find(d=>d.format.seeds.includes(id))?.seedPoints[id] ?? this.standings.find(s=>s.id===id)?.points;
  }
  move(f:PlayoffFormat,i:number,j:number){if(j<0||j>=f.seeds.length)return;[f.seeds[i],f.seeds[j]]=[f.seeds[j],f.seeds[i]];this.changed.emit();}
  available(f:PlayoffFormat){return this.standings.filter(s=>s.division===f.division && !f.seeds.includes(s.id) && this.view.season.pairs.some(p=>p.active && p.id===s.id));}
  addRound(f:PlayoffFormat){const last=f.rounds.at(-1);f.rounds.splice(-1,0,{...last,slots:[...last.slots],advance:1});this.changed.emit();}
}
