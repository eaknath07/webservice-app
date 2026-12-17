import {test} from 'node:test';
import assert from 'node:assert/strict';
import {weekOf,peakAllocation} from '../build/server/rules.js';
import {csvCell,textPdf} from '../build/server/exports.js';

test('UTC weeks start on Monday, including across years',()=>{
  assert.equal(weekOf('2023-01-01'),'2022-12-26');
  assert.equal(weekOf('2023-01-02'),'2023-01-02');
});
test('CSV neutralizes spreadsheet formulas and PDF paginates',()=>{
  assert.equal(csvCell(' =1+1'),`"' =1+1"`);
  assert.equal(csvCell('a"b'),'"a""b"');
  const pdf=textPdf('Delivery (week)',Array.from({length:50},(_,i)=>`row ${i}`)).toString();
  assert.match(pdf,/\/Count 2/);
  assert.match(pdf,/row 49/);
  const offset=Number(pdf.split('startxref\n')[1]?.split('\n')[0]);
  assert.equal(pdf.slice(offset,offset+4),'xref');
});
test('capacity treats endpoints as inclusive without summing disjoint allocations',()=>{
  const start={start:'2025-01-01',end:'2025-01-03',percent:60};
  assert.equal(peakAllocation([start,{start:'2025-01-04',end:'2025-01-05',percent:55}]),60);
  assert.equal(peakAllocation([start,{start:'2025-01-03',end:'2025-01-04',percent:55}]),115);
});
