import { beforeEach, describe, expect, it } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { configureComponentTests } from '../../test-support';
import { ScramblerComponent } from './scrambler.component';
import { generateScramble } from './scramble-engine';
import { Player } from '../data-models/player.model';

describe('Scrambler setup after framework migration', () => {
 let fixture: ComponentFixture<ScramblerComponent>;
 beforeEach(async () => {
  await configureComponentTests();
  fixture = TestBed.createComponent(ScramblerComponent);
  fixture.detectChanges();
  await Promise.resolve();
  fixture.detectChanges();
 });
 function configureRoster(count: number, courts: number) {
  const component = fixture.componentInstance;
  const players = Array.from({length: count}, (_, index) =>
    ({id: index + 1, isMale: index % 5 !== 0} as Player));
  Object.defineProperty(component, 'nightConfigurationRoster', {get: () => players});
  component.nightMaximumCourts = courts;
  return {component, players};
 }

 it.each([[61, 8], [63, 8], [76, 10]])('keeps 16 teams for %i players and %i courts', async (count, courts) => {
  const {component, players} = configureRoster(count, courts);
  component.selectTeamConfigurationMode('count');
  component.updateTeamSize(16);
  component.nightNoByes = true;
  expect(component.nightConfigurationEstimate).toMatchObject({teams: 16, matchups: 8, assigned: count, byes: 0});
  expect(component.nightCapacityError).toBe('');
  expect(component.nightSuggestions).toEqual({roster: [], byes: []});
  const result = await generateScramble({players, mode: 'balanced', numberOfTeams: component.numberOfTeams,
    maximumCourts: courts, noByes: true}, maximum => Math.floor(maximum * .42));
  expect(result.status).toBe('success');
  expect(result.teams).toHaveLength(16);
  expect(result.teams.flat()).toHaveLength(count);
  component.nightMaximumCourts = 7;
  expect(component.nightCapacityError).toContain('16 teams require 8 courts');
  expect(component.numberOfTeams).toBe(16);
  component.selectTeamConfigurationMode('size');
  component.selectTeamConfigurationMode('count');
  expect(component.numberOfTeams).toBe(16);
 });

 it('keeps size suggestions within the selected cap and court capacity', () => {
  const {component} = configureRoster(76, 10);
  component.updateNumberOfTeams(4);
  expect(component.nightConfigurationEstimate).toMatchObject({teams: 20, matchups: 10, assigned: 76});
  const suggestions = component.nightSuggestions;
  expect(suggestions.roster).toHaveLength(0);
  expect(suggestions.byes.length).toBeGreaterThan(0);
  expect(suggestions.byes.some(option => option.title === 'More 3 Player Games')).toBe(true);
  for (const {plan} of suggestions.byes) {
    expect(plan.breakdown.every(pair => pair.first <= 4 && pair.second <= 4)).toBe(true);
    expect(plan.matchups).toBeLessThanOrEqual(10);
    expect(plan.assigned + plan.byes).toBe(76);
  }
  component.nightNoByes = true;
  expect(component.nightSuggestions.byes).toHaveLength(0);
  component.nightMaximumCourts = 8;
  expect(component.nightCapacityError).toContain('12 cannot fit');
  component.nightNoByes = false;
  const {plan, title} = component.nightSuggestions.byes[0];
  expect(title).toBe('Maximum Participation');
  component.applyNightSuggestion(plan);
  expect(component.teamConfigurationMode).toBe('size');
  expect(component.nightTargetPlaying).toBe(64);
 });

 it('renders the existing setup with all four rules collapsed by default', () => {
  expect(fixture.nativeElement.textContent).toContain('Scrambler Setup');
  const rules = fixture.nativeElement.querySelector('details.scramble-rules');
  expect(rules.open).toBe(false);
  expect(rules.querySelectorAll('mat-checkbox').length).toBe(4);
 });
 it('retains an enabled rule while its disclosure closes and reopens', () => {
  const rules = fixture.nativeElement.querySelector('details.scramble-rules');
  rules.open = true;
  rules.dispatchEvent(new Event('toggle'));
  const option = Array.from(rules.querySelectorAll('mat-checkbox')).find((element: HTMLElement) => element.textContent.includes('Prioritize fewer')) as HTMLElement;
  option.querySelector('input').click();
  fixture.detectChanges();
  expect(fixture.componentInstance.prioritizePreviousTeammates).toBe(true);
  rules.open = false;
  rules.dispatchEvent(new Event('toggle'));
  rules.open = true;
  rules.dispatchEvent(new Event('toggle'));
  fixture.detectChanges();
  expect(fixture.componentInstance.prioritizePreviousTeammates).toBe(true);
  expect(rules.querySelector('summary').getAttribute('aria-expanded')).toBe('true');
 });
});
