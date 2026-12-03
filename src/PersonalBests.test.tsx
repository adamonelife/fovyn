import {describe,expect,it} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {cutoffFor,E1RMCalculator,ExerciseDetail} from './PersonalBests';
import {buildStrengthAnalytics,type StrengthSet} from './strengthDomain';

describe('personal bests presentation',()=>{
 it('computes inclusive day ranges and calendar-month boundaries',()=>{
  const now=new Date(2026,11,3,12);
  expect(cutoffFor('30 days',now)).toBe('2026-11-04');
  expect(cutoffFor('90 days',now)).toBe('2026-09-05');
  expect(cutoffFor('6 months',now)).toBe('2026-06-03');
  expect(cutoffFor('1 year',now)).toBe('2025-12-03');
  expect(cutoffFor('All time',now)).toBeNull();
  expect(cutoffFor('6 months',new Date(2026,7,31,12))).toBe('2026-02-28');
 });
 it('renders an immediate formula estimate with explicit non-prescriptive loading values',()=>{
  const markup=renderToStaticMarkup(<E1RMCalculator initialWeight={60} initialReps={5}/>);
  expect(markup).toContain('70 kg');
  expect(markup).toContain('not training prescriptions');
  expect(markup).toContain('Epley formula');
 });
 it('shows a recorded single without inflating its weight, and warns for high repetitions',()=>{
  const single=renderToStaticMarkup(<E1RMCalculator initialWeight={100} initialReps={1}/>);
  expect(single).toContain('Recorded single-rep weight');
  expect(single).toContain('100 kg');
  const high=renderToStaticMarkup(<E1RMCalculator initialWeight={50} initialReps={15}/>);
  expect(high).toContain('75 kg');
  expect(high).toContain('not eligible for official e1RM PBs');
 });
 it('shows explicit empty states rather than fabricated records',()=>{
  const set:StrengthSet={id:'set-1',exerciseId:'ex-1',exerciseName:'Incline press',sessionId:'s-1',date:'2026-12-03',weightKg:0,reps:8,completed:false};
  const markup=renderToStaticMarkup(<ExerciseDetail record={buildStrengthAnalytics([set]).exercises[0]}/>);
  expect(markup).toContain('No qualifying set');
  expect(markup).toContain('No qualifying sets in this time period');
  expect(markup).not.toContain('0 kg');
 });
});
