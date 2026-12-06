import { CSSProperties, FC } from "react"
import type { PublishCheckpoint } from "@/utils/publishCheckpoint"

interface PublishCheckpointModalContentProps {
  appName: string
  isPublic: boolean
  checkpoint: PublishCheckpoint
}

const containerStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "12px",
  color: "#1d2129",
  fontSize: "13px",
  lineHeight: 1.6,
}

const noticeStyle: CSSProperties = {
  padding: "10px 12px",
  borderRadius: "8px",
  background: "#f2f3f5",
  color: "#4e5969",
}

const summaryGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "96px minmax(0, 1fr)",
  gap: "6px 12px",
  margin: 0,
}

const labelStyle: CSSProperties = {
  color: "#86909c",
  fontWeight: 500,
}

const valueStyle: CSSProperties = {
  minWidth: 0,
  wordBreak: "break-all",
}

const codeStyle: CSSProperties = {
  fontFamily:
    "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
  fontSize: "12px",
}

const actionListStyle: CSSProperties = {
  margin: 0,
  paddingLeft: "18px",
}

const excludedStyle: CSSProperties = {
  color: "#f53f3f",
}

export const PublishCheckpointModalContent: FC<
  PublishCheckpointModalContentProps
> = ({ appName, isPublic, checkpoint }) => {
  return (
    <div style={containerStyle}>
      <div style={noticeStyle}>
        点击确认后，系统会冻结当前确认时刻的<strong>已保存应用快照</strong>
        ，生成检查点并递增公开版本；构建失败不会推进版本。编辑器中尚未保存/同步的内容不会进入本次发布。
      </div>
      <dl style={summaryGridStyle}>
        <dt style={labelStyle}>应用</dt>
        <dd style={valueStyle}>{appName}</dd>

        <dt style={labelStyle}>发布范围</dt>
        <dd style={valueStyle}>{isPublic ? "公开应用" : "私有部署"}</dd>

        <dt style={labelStyle}>公开版本</dt>
        <dd style={valueStyle}>
          v{checkpoint.basePublicVersion} → v{checkpoint.targetPublicVersion}
        </dd>

        <dt style={labelStyle}>检查点</dt>
        <dd style={{ ...valueStyle, ...codeStyle }}>
          {checkpoint.checkpointId}
        </dd>

        <dt style={labelStyle}>快照指纹</dt>
        <dd style={{ ...valueStyle, ...codeStyle }}>
          {checkpoint.snapshotFingerprint}
        </dd>

        <dt style={labelStyle}>发布操作</dt>
        <dd style={valueStyle}>
          <ul style={actionListStyle}>
            {checkpoint.includedActionIds.map((actionId) => (
              <li key={actionId} style={codeStyle}>
                {actionId}
              </li>
            ))}
          </ul>
        </dd>

        <dt style={labelStyle}>未保存排除</dt>
        <dd style={valueStyle}>
          {checkpoint.excludedPendingChangeIds.length > 0 ? (
            <span style={excludedStyle}>
              已排除 {checkpoint.excludedPendingChangeIds.length} 项：
              {checkpoint.excludedPendingChangeIds.join("、")}
            </span>
          ) : (
            <span>未检测到待发布的未保存改动</span>
          )}
        </dd>
      </dl>
    </div>
  )
}

PublishCheckpointModalContent.displayName = "PublishCheckpointModalContent"
