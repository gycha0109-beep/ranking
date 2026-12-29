export const normalizedEntryLabel=(label:string)=>label.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('ko-KR')
