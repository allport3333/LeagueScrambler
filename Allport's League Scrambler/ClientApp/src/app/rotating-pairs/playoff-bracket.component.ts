import {Component, EventEmitter, Input, OnChanges, Output} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {RouterLink} from '@angular/router';
import {MatButtonModule} from '@angular/material/button';
import {renderMatchupPrint} from '../matchup-print';
import {PlayoffDivision, PlayoffFormat, PlayoffRound, View, Week} from './rotating-pairs';
import {PlayoffFormatComponent, stageName, stageSize} from './playoff-format.component';

@Component({selector:'app-playoff-bracket',imports:[FormsModule,RouterLink,MatButtonModule,PlayoffFormatComponent],templateUrl:'./playoff-bracket.component.html',styleUrl:'./playoff.component.css'})
export class PlayoffBracketComponent implements OnChanges {
  @Input() view:View;
  @Input() owner:Week;
  @Input() leagueId:number;
  @Input() manage=false;
  @Input() operate=false;
  @Output() command=new EventEmitter<{action:string;fields:Record<string,unknown>}>();
  title=stageName;size=stageSize;
  ruleEdit:PlayoffFormat | null=null;
  editRules(d:PlayoffDivision){this.ruleEdit=structuredClone(d.format);}
  editor=''; editedDivision=''; editedStage=0;
  get pendingCourtEdit(){return this.editor ? {division:this.editedDivision,playoffStage:this.editedStage,assignments:this.edits} : null;}
  edits:{number:number;slot:string;ids:number[]}[]=[];
  orders:Record<string,number[]>={};
  newDate=''; times=''; editingTimes='';
  ngOnChanges(){this.ruleEdit=null;this.editor='';this.orders={};this.editingTimes='';}
  get results(){return this.view.playoffs?.[this.owner.date] ?? {};}
  name(id:number){return this.view.season.pairs.find(p=>p.id===id)?.name;}
  names(ids:number[]){return ids.map(id=>this.name(id)).join(', ');}
  day(date:string){return this.view.season.weeks.find(w=>w.date===date);}
  courts(d:PlayoffDivision,i:number){return (this.day(d.format.rounds[i].date)?.courts ?? []).filter(c=>c.playoffStage===i && c.seats[0].division===d.format.division);}
  canWithdraw(d:PlayoffDivision,i:number){const courts=this.courts(d,i);return courts.length>0 && courts.every(c=>!c.protected);}
  seed(d:PlayoffDivision,id:number){return d.format.seeds.indexOf(id)+1;}
  trimTime=(t:string)=>t.trim();
  courtsExpected(f:PlayoffDivision['format'],stage:number){return Array.from({length:this.size(f,stage).courts},(_,i)=>i+1);}
  hasWildcards=(r:PlayoffRound)=>r.wildcards>0;
  finalPaths(d:PlayoffDivision,i:number){
    const f=d.format;
    if(!i)return [];
    const prior=f.rounds[i-1], previous=this.title(i-1,f.rounds.length).toLowerCase();
    const actual=this.results[f.division]?.[i-1]?.courts;
    const labels=actual?.length?actual.map(c=>'court '+c.number+' at '+c.slot):this.courtsExpected(f,i-1).map(n=>'court '+n+' (assignment pending)');
    const paths=labels.flatMap(c=>Array.from({length:prior.advance},(_,n)=>
      (prior.advance===1?'Winner':'Place '+(n+1))+' of '+previous+' '+c));
    for(let n=0;n<prior.wildcards;n++)paths.push(previous+' wildcard '+(n+1));
    for(let n=0;n<prior.byes;n++)paths.push('Bye recipient '+(n+1)+' from '+previous);
    return paths;
  }
  strength(d:PlayoffDivision,places:{id:number}[]){return (places.reduce((sum,p)=>sum+this.seed(d,p.id),0)/places.length).toFixed(1);}
  send(action:string,d:PlayoffDivision,i:number,extra:Record<string,unknown>={}) {
    this.command.emit({action,fields:{division:d.format.division,playoffStage:i,...extra}});
  }
  edit(d:PlayoffDivision,i:number){
    this.editor=d.format.division+i;this.editedDivision=d.format.division;this.editedStage=i;
    this.edits=this.courts(d,i).map(c=>({number:c.number,slot:c.slot,ids:c.seats.map(s=>s.pairId)}));
  }
  swap(row:{ids:number[]},pos:number,id:number){
    const other=this.edits.find(e=>e.ids.includes(id));
    if(other)other.ids[other.ids.indexOf(id)]=row.ids[pos];row.ids[pos]=id;
  }
  order(key:string,ids:number[]){return this.orders[key] ?? ids;}
  promote(key:string,ids:number[],index:number){const sorted=[...this.order(key,ids)];[sorted[index-1],sorted[index]]=[sorted[index],sorted[index-1]];this.orders[key]=sorted;}
  print(panel:HTMLElement,schedule:boolean){
    const popup=window.open('','_blank');if(!popup)return;
    const content=panel.cloneNode(true) as HTMLElement;
    content.querySelectorAll('.screen-only,button,a,input,select,details').forEach(el=>el.remove());
    content.querySelector('h2').textContent=schedule?'Playoff schedule':'Playoff bracket';
    if(schedule)content.querySelectorAll('.result-summary').forEach(el=>el.remove());
    renderMatchupPrint(popup,schedule?'Playoff Schedule':'Playoff Bracket',content.outerHTML,
      '@page{size:letter landscape;margin:.4in}body{font:11pt Arial;color:#162d40}h2,h3,h4,p{margin:.15in 0}.division{break-before:page}.division:first-of-type{break-before:auto}.stage{break-inside:auto;margin-bottom:.15in}.court-set{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.07in}.court-places{list-style:none;padding-left:0}.court{border:1px solid #8193a3;padding:.13in;break-inside:avoid}ol{padding-left:1.4em}small{display:block}');
    popup.focus();popup.print();
  }
}
