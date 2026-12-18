import React from 'react'
import { NotificationLevel, SessionNotification } from '../../types'

interface NotificationListProps {
  notifications: SessionNotification[]
  maxHeight?: number
  emptyMessage?: string
}

const LEVEL_LABELS: Record<NotificationLevel, string> = {
  info: 'INFO',
  warning: 'WARN',
  orange: 'ALERT',
  red: 'CRITICAL',
  error: 'ERROR'
}

export const NotificationList: React.FC<NotificationListProps> = ({
  notifications,
  maxHeight = 260,
  emptyMessage = 'No notifications recorded.'
}) => {
  if (notifications.length === 0) {
    return <p className="muted-text">{emptyMessage}</p>
  }

  return (
    <div className="notif-list" style={{ maxHeight, overflowY: 'auto' }}>
      {notifications.map((n, index) => (
        <div key={n.id ?? `${n.timestamp}-${index}`} className="notif-row">
          <span className="mono notif-time">
            {new Date(n.timestamp).toLocaleTimeString([], { hour12: false })}
          </span>
          <span className={`level-badge ${n.level}`}>{LEVEL_LABELS[n.level] ?? n.level}</span>
          <span className="notif-msg">{n.message}</span>
        </div>
      ))}
    </div>
  )
}
