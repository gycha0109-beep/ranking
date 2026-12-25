import details from './starter-details.json'
import articleDetails from './starter-article-details.json'
import workReferences from './starter-work-references.json'
import type {StarterEntry, PreviewDetailData} from './StarterContent'

type StarterDetails=Record<string,Record<string,{meta:string[];description:string}>>
const enriched=details as StarterDetails
const topicDetails=articleDetails as StarterDetails
const officialReferences=workReferences as Record<string,{publisher:string;url:string}>

export function previewDetailFor(article: StarterEntry): PreviewDetailData {
  const output: PreviewDetailData = {details:Object.create(null),references:Object.create(null)}
  for(const item of article.items){
    const detail=topicDetails[article.id]?.[item.label]??enriched[article.category]?.[item.label]
    const reference=officialReferences[article.category+':'+item.label]
    if(detail)output.details[item.label]=detail
    if(reference)output.references[item.label]=reference
  }
  return {details:{...output.details},references:{...output.references}}
}
