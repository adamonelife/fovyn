import {describe,it,expect} from 'vitest';
import {findDuplicate,toBookDraft,existingSeriesName} from './bookCatalogueDomain';
import type {Book} from './weeklyRepository';
const work={workId:'OL12W',title:'The Goal',author:'Eliyahu M. Goldratt',year:1984,coverUrl:'',editionId:'OL42M',description:''};
const edition={editionId:'OL42M',title:'The Goal',publisher:'Publisher',year:2004,edition:'Third edition',isbns:['9780884271956'],coverUrl:'',series:['Example series'],description:''};
describe('book discovery',()=>{
 it('preserves selected edition, default status and ownership independently',()=>{const b=toBookDraft(work,edition,'want','owned','Example series',null);expect(b.status).toBe('want');expect(b.ownership).toBe('owned');expect(b.source_reference).toContain('OL12W');expect(b.source_reference).toContain('OL42M');expect(b.source_reference).toContain('9780884271956');expect(b.series_order).toBeNull()});
 it('identifies same work across editions',()=>{const b={...toBookDraft(work,edition,'want','unknown','',null),id:'old'} as Book;const other=toBookDraft(work,{...edition,editionId:'OL43M',title:'Translated title'},'completed','unknown','',null);expect(findDuplicate([b],other)?.id).toBe('old')});
 it('identifies old imports via normalized title/author',()=>{const b={id:'old',title:'THE GOAL!',author:'Eliyahu M Goldratt',edition:'',format:'book'} as Book;expect(findDuplicate([b],toBookDraft(work,undefined,'want','unknown','',null))?.id).toBe('old')});
 it('matches ISBN-10 and ISBN-13 aliases',()=>{const b={id:'old',title:'Another language',author:'Other spelling',edition:'ISBN 0-88427-195-1'} as Book;expect(findDuplicate([b],toBookDraft(work,edition,'want','unknown','',null))?.id).toBe('old')});
 it('does not confuse different authors with the same title',()=>{const b={id:'old',title:'The Goal',author:'Different author',edition:''} as Book;expect(findDuplicate([b],toBookDraft(work,undefined,'want','unknown','',null))).toBeUndefined()});
 it('associates exact normalized series and leaves ambiguity unassigned',()=>{expect(existingSeriesName(['Example Series'],['example series'])).toBe('Example Series');expect(existingSeriesName([],['One','Two'])).toBe('')});
});
