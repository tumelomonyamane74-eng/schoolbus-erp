import { useState } from 'react'
import { db, useDB } from '../lib/db'
import { PageHeader, DataTable, SearchBox, RangePicker, useRange } from '../components/ui'
import { fmtDateTime, inRange } from '../lib/utils'

export default function Audit() {
  useDB()
  const range = useRange('week')
  const [q, setQ] = useState('')
  const rows = db.all('audit_logs')
    .filter((a) => inRange(a.created_at, range.from, range.to))
    .filter((a) => !q || `${a.user_name} ${a.action} ${a.entity} ${a.details}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, 1000)
  return (
    <div className="page">
      <PageHeader title="Activity log" subtitle="Every important action, who did it and when" />
      <div className="toolbar"><RangePicker range={range} /><SearchBox value={q} onChange={setQ} /></div>
      <DataTable rows={rows} empty="No activity" columns={[
        { label: 'When', render: (a) => fmtDateTime(a.created_at) },
        { label: 'Who', render: (a) => a.user_name },
        { label: 'Action', render: (a) => <b>{a.action}</b> },
        { label: 'What', render: (a) => a.entity },
        { label: 'Details', render: (a) => a.details },
      ]} />
    </div>
  )
}
