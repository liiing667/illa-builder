import { css } from "@emotion/react"
import { getColor } from "@illa-design/react"

export const adjudicationContentStyle = css`
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
  max-height: 420px;
`

export const adjudicationTipStyle = css`
  font-size: 13px;
  line-height: 20px;
  color: ${getColor("grayBlue", "02")};
  word-break: break-word;
`

export const pageSummaryStyle = css`
  padding: 8px 12px;
  border-radius: 4px;
  background: ${getColor("orange", "07")};
  font-size: 12px;
  line-height: 18px;
  color: ${getColor("orange", "03")};
`

export const consumerListStyle = css`
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  padding-right: 4px;
`

export const consumerCardStyle = css`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid ${getColor("grayBlue", "08")};
  border-radius: 4px;
`

export const consumerHeaderStyle = css`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
`

export const consumerNameStyle = css`
  font-size: 13px;
  font-weight: 500;
  color: ${getColor("grayBlue", "02")};
  word-break: break-all;
`

export const consumerMetaStyle = css`
  font-size: 12px;
  color: ${getColor("grayBlue", "04")};
`

export const referencePathStyle = css`
  font-size: 12px;
  line-height: 18px;
  color: ${getColor("grayBlue", "03")};
  word-break: break-all;
`

export const strategyRowStyle = css`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`
