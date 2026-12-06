# 协作者实时权限版本（real-time permission version）

## 背景问题

团队成员角色被降级后，旧版本存在以下问题：

1. 已经打开的协作 WebSocket 连接没有关闭，成员仍能通过该连接提交组件修改；
2. 协作者列表已经显示该成员被移除，但发布入口仍停留在上一个人的可发布状态；
3. 本地未保存的编辑没有被撤销，降级后文档与已发布版本不一致。

## 整体设计

所有权限相关 UI（协作者列表、发布按钮、编辑器写入守卫）只读取同一份
**成员快照（member snapshot）**，快照中的每一行都带有角色 `userRole` 与
单调递增的 `permissionVersion`。

```
服务端角色变更
   │  WebSocket 广播 permissionVersionChange/remote
   ▼
receiveMessage  → collaborators/updateMemberPermissionVersion
   │
   ├─ collaboratorsReducer：原子更新 memberSnapshot、
   │      currentPermissionVersion、canEditApp、inRoomUsers
   ├─ permissionListener：若当前用户写权限被撤销
   │      → rollbackUnsynchronizedEdits() 回放 undo 栈撤销未保存编辑
   ├─ permissionWriteGuard（middleware，位于 reduxAsync 之前）：
   │      拦截 components/action 的本地写 action，使其无法再通过
   │      仍然打开的协作连接发送
   └─ UI：
          - PageNavBar 协作者列表读取 getActiveCollaboratorSnapshot
          - 发布按钮读取 getCurrentUserCanEditApp，降级后 disabled
          - 编辑器展示只读遮罩 permissionBlockerStyle
```

## 关键不变量

- **同一份快照**：协作者列表与发布入口都从 `state.currentApp.collaborators.memberSnapshot`
  派生，不会再出现“列表已移除、按钮仍可发布”的状态分裂。
- **版本单调**：`isNewerPermissionVersion` 保证重复或乱序消息不会让已撤销的
  写权限“复活”，也不会重复触发回滚。
- **连接保持、在线状态不受影响**：降级不断开 WebSocket，其他协作者的
  `isActive` / 在线状态完全保留，只有被移除的成员会从列表过滤掉。
- **回滚不外发**：撤销未保存编辑时派发的 action 带有
  `from: "permission-rollback"` 标记，写入守卫放行、`sendMessage` 不广播、
  undo/redo 中间件不记录。

## 测试场景映射（“应用协作者的实时权限版本”流程）

1. 窗口 A 与窗口 B 以可编辑角色进入同一个 app 房间；
2. 在窗口 B 中编辑组件（产生本地未保存修改，进入 undo 栈）；
3. 在窗口 A 将窗口 B 成员降级（EDITOR → VIEWER），服务端推送新版本快照；
4. 窗口 B 收到广播后：
   - `canEditApp` 翻转为 `false`，后续本地 `components/*`、`action/*`
     写 action 被 `permissionWriteGuard` 拦截；
   - undo 栈被排空，未保存修改回滚到最后一次已保存状态；
   - 协作者列表与发布按钮同时基于新快照刷新（发布按钮置灰）；
   - 窗口 A 及其他协作者的在线状态不受影响。

纯逻辑与 reducer 行为由 `__tests__/` 下的 node 原生测试覆盖：

```bash
cd apps/builder
npm run test:permission
```
