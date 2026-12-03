import {Component, EventEmitter, Input, Output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {PlayoffFormat, PlayoffRound, View} from './rotating-pairs';
import {parseWallTimes, wallTimes} from '../league-time';

export function stageName(index:number,format:PlayoffFormat) {
  const length=format.rounds.length;
  if(format.tiered && index===length-1 && length>1)return 'Championship and placement courts';
  return index===length-1?'Championship':index===0?'Opening round':index===length-2?'Semifinals':'Round '+(index+1);
}
export function tierName(tier:number) {
  return ['Championship','Second tier','Third tier','Fourth tier'][tier-1];
}
export function placementRange(tier:number) {
  return 'Places '+(tier*4-3)+'–'+tier*4;
}
export function stageSize(format:PlayoffFormat, stage:number) {
  let field=format.seeds.length;
  if(format.tiered) {
    const courts=field>=4 && field<=16 && field%4===0?field/4:0;
    return {field,courts,next:field};
  }
  for(let i=0;i<stage;i++){
    const r=format.rounds[i];
    if((field-r.byes)%4!==0 || r.byes>=field)return {field,courts:0,next:0};
    field=(field-r.byes)/4*r.advance+r.wildcards+r.byes;
  }
  const r=format.rounds[stage],courts=(field-r.byes)%4===0?(field-r.byes)/4:0;
  return {field,courts,next:courts*r.advance+r.wildcards+r.byes};
}
@Component({selector:'app-playoff-format',imports:[FormsModule],templateUrl:'./playoff-format.component.html',styleUrl:'./playoff.component.css'})
export class PlayoffFormatComponent {
  @Input() formats:PlayoffFormat[]=[];
  @Input() view:View;
  @Input() seedsOnly=false;
  @Input() locked=false;
  @Input() firstEditableStage=0;
  @Input() canChangeFormat=false;
  @Input() showAdvanced=false;
  @Output() changed=new EventEmitter<void>();
  title=stageName;size=stageSize;tierName=tierName;range=placementRange;
  readonly times=wallTimes;
  changeTimes(round:PlayoffRound, value:string) {
    round.slots = parseWallTimes(value) ?? value.split(',').map(time=>time.trim());
  }
  tiers(f:PlayoffFormat){return Array.from({length:stageSize(f,0).courts},(_,i)=>i+1);}
  player(id:number){return this.view.season.pairs.find(p=>p.id===id)?.name;}
  get standings(){return this.view.playoffSeedStandings?.[this.formats[0]?.rounds[0]?.date] ?? [];}
  standing(id:number){return this.standings.find(s=>s.id===id);}
  defaultSeed(f:PlayoffFormat,id:number){
    return this.standings.filter(s=>s.division===f.division && f.seeds.includes(s.id)).findIndex(s=>s.id===id)+1;
  }
  manualSeed(f:PlayoffFormat,id:number,index:number){
    const division=this.view.season.weeks.find(w=>w.date===f.rounds[0]?.date)?.bracket?.find(d=>d.format.division===f.division);
    if(division?.format.seeds[index]===id && division.manualSeedPositions?.[id]===index)return true;
    if(this.locked)return false;
    const automatic=this.defaultSeed(f,id);
    return automatic>0 && automatic!==index+1;
  }
  move(f:PlayoffFormat,i:number,j:number){if(j<0||j>=f.seeds.length)return;[f.seeds[i],f.seeds[j]]=[f.seeds[j],f.seeds[i]];this.changed.emit();}
  available(f:PlayoffFormat){return this.standings.filter(s=>s.division===f.division && !f.seeds.includes(s.id) && this.view.season.pairs.some(p=>p.active && p.id===s.id));}
  addRound(f:PlayoffFormat){const last=f.rounds.at(-1);f.rounds.splice(-1,0,{...last,slots:[...last.slots],advance:1});this.changed.emit();}
  setCustom(f:PlayoffFormat,custom:boolean){
    f.tiered=!custom;
    if(!custom){
      const opening=f.rounds[0], final=f.rounds.at(-1);
      f.rounds=f.seeds.length>4
        ? [{...opening,byes:0,advance:1,wildcards:Math.max(0,4-Math.floor(f.seeds.length/4))},
           {...final,byes:0,advance:0,wildcards:0}]
        : [{...opening,byes:0,advance:0,wildcards:0}];
    }
    this.changed.emit();
  }
}
