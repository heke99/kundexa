// De riktiga typsnitts- och radbrytningsmodulerna, för prov som laddar
// `generate-contract-pdf.ts` med `require` i stället för genom bygget.
const fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'../..');
function load(file,mocks={}){const exports={};const source=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;new Function('exports','require',source)(exports,id=>id in mocks?mocks[id]:require(id));return exports;}
const pdfText=load('supabase/functions/_shared/pdf-text.ts');
const pdfFont=load('src/lib/pdf-font.ts',{'../../supabase/functions/_shared/pdf-font':load('supabase/functions/_shared/pdf-font.ts'),'../../supabase/functions/_shared/pdf-text':pdfText});
module.exports={'@/lib/pdf-font':pdfFont,'../../../supabase/functions/_shared/pdf-text':pdfText};
