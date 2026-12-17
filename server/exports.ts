export function csvCell(value:unknown){
  let string=String(value??'');
  if(typeof value==='string'&&/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/u.test(string))string="'"+string;
  return `"${string.replaceAll('"','""')}"`;
}
function pdfText(s:string){return s.normalize('NFKD').replace(/[^\x20-\x7e]/g,'?').replace(/[()\\]/g,'\\$&');}
export function textPdf(title:string, lines:string[]){
  const pages:string[][]=[];for(let i=0;i<Math.max(1,lines.length);i+=42)pages.push(lines.slice(i,i+42));
  const objects=['<< /Type /Catalog /Pages 2 0 R >>',`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_,i)=>`${4+2*i} 0 R`).join(' ')}] >>`,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  pages.forEach((page,i)=>{
    const contents=`BT /F1 16 Tf 45 750 Td (${pdfText(title)}) Tj /F1 10 Tf\n${page.map(line=>`0 -16 Td (${pdfText(line.slice(0,105))}) Tj`).join('\n')}\nET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5+2*i} 0 R >>`, `<< /Length ${Buffer.byteLength(contents)} >>\nstream\n${contents}\nendstream`);
  });
  let result='%PDF-1.4\n';const offsets=['0000000000 65535 f '];
  objects.forEach((obj,i)=>{offsets.push(`${String(Buffer.byteLength(result)).padStart(10,'0')} 00000 n `); result+=`${i+1} 0 obj\n${obj}\nendobj\n`;});
  return Buffer.from(`${result}xref\n0 ${offsets.length}\n${offsets.join('\n')}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${Buffer.byteLength(result)}\n%%EOF\n`);
}
