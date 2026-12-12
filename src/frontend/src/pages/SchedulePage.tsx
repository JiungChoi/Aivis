import { useState, useEffect, useRef, useCallback } from 'react';
import { scheduleService, type ScheduleItem, type ScheduleCategory } from '../services/scheduleService';
import { toMins, minsToTimeStr } from '../utils/time';
import { CATEGORY_BG } from './schedule/constants';
import { AddEventModal } from './schedule/AddEventModal';

const SLOT_H = 28;

function toDateKey(y: number, mo: number, d: number) { return `${y}-${String(mo+1).padStart(2,'0')}-${String(d).padStart(2,'0')}`; }

export default function SchedulePage() {
  const today = new Date();
  const [viewYear, setViewYear] = useState(today.getFullYear());
  const [viewMonth, setViewMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState(toDateKey(today.getFullYear(), today.getMonth(), today.getDate()));
  const [monthSchedules, setMonthSchedules] = useState<Record<string, ScheduleItem[]>>({});
  const [daySchedules, setDaySchedules] = useState<ScheduleItem[]>([]);

  // Modal
  const [showModal, setShowModal] = useState(false);
  const [newStartTime, setNewStartTime] = useState('09:00');
  const [newEndTime, setNewEndTime] = useState('10:00');

  // Drag-to-create
  const dragCreateRef = useRef<{ startSlot: number; currentSlot: number } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ startSlot: number; currentSlot: number } | null>(null);

  // Resize ref
  const resizingRef = useRef<{
    id: string; startY: number; origEndMins: number; currentEndMins: number;
    date: string; startTime: string; title: string; category: ScheduleCategory; description?: string;
  } | null>(null);

  // Timeline scroll ref
  const timelineRef = useRef<HTMLDivElement>(null);

  // Load month schedules
  useEffect(() => {
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    Promise.all(
      Array.from({ length: daysInMonth }, (_, i) => {
        const dateKey = toDateKey(viewYear, viewMonth, i + 1);
        return scheduleService.getByDate(dateKey).then(items => ({ dateKey, items }));
      })
    ).then(results => {
      const map: Record<string, ScheduleItem[]> = {};
      results.forEach(({ dateKey, items }) => { map[dateKey] = items; });
      setMonthSchedules(map);
    }).catch(() => {});
  }, [viewYear, viewMonth]);

  // Load selected day
  useEffect(() => {
    scheduleService.getByDate(selectedDate)
      .then(setDaySchedules)
      .catch(() => {});
  }, [selectedDate]);

  // Scroll to current time
  useEffect(() => {
    if (timelineRef.current) {
      const now = new Date();
      const mins = now.getHours() * 60 + now.getMinutes();
      timelineRef.current.scrollTop = Math.max(0, (mins / 30) * SLOT_H - 100);
    }
  }, [selectedDate]);

  function prevMonth() {
    if (viewMonth === 0) { setViewYear(y => y - 1); setViewMonth(11); }
    else setViewMonth(m => m - 1);
  }
  function nextMonth() {
    if (viewMonth === 11) { setViewYear(y => y + 1); setViewMonth(0); }
    else setViewMonth(m => m + 1);
  }

  const todayKey = toDateKey(today.getFullYear(), today.getMonth(), today.getDate());

  function getItemEndMins(item: ScheduleItem) {
    return item.endTime ? toMins(item.endTime) : toMins(item.startTime) + 60;
  }

  async function handleAddEvent(data: { title: string; startTime: string; endTime: string; category: ScheduleCategory; description?: string }) {
    setShowModal(false);
    try {
      await scheduleService.create({ date: selectedDate, startTime: data.startTime, endTime: data.endTime, title: data.title, category: data.category, description: data.description });
      const refreshed = await scheduleService.getByDate(selectedDate);
      setDaySchedules(refreshed);
      setMonthSchedules(prev => ({ ...prev, [selectedDate]: refreshed }));
    } catch { /* no-op */ }
  }

  async function handleDelete(id: string) {
    try {
      await scheduleService.remove(id);
      const refreshed = await scheduleService.getByDate(selectedDate);
      setDaySchedules(refreshed);
      setMonthSchedules(prev => ({ ...prev, [selectedDate]: refreshed }));
    } catch { /* no-op */ }
  }

  const handleTimelineMouseDown = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-event-block]')) return;
    if (e.button !== 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    const startSlot = Math.floor(relY / SLOT_H);
    dragCreateRef.current = { startSlot, currentSlot: startSlot };
    setDragPreview({ startSlot, currentSlot: startSlot });

    function onMouseMove(ev: MouseEvent) {
      if (!dragCreateRef.current || !timelineRef.current) return;
      const colRect = timelineRef.current.getBoundingClientRect();
      const headerH = 46;
      const relativeY = ev.clientY - colRect.top + timelineRef.current.scrollTop - headerH;
      const currentSlot = Math.max(dragCreateRef.current.startSlot, Math.floor(relativeY / SLOT_H));
      dragCreateRef.current.currentSlot = currentSlot;
      setDragPreview({ startSlot: dragCreateRef.current.startSlot, currentSlot });
    }

    function onMouseUp() {
      const data = dragCreateRef.current;
      dragCreateRef.current = null;
      setDragPreview(null);
      if (data) {
        const startMins = data.startSlot * 30;
        const endMins   = Math.min((data.currentSlot + 1) * 30, 24 * 60);
        setNewStartTime(minsToTimeStr(startMins));
        setNewEndTime(minsToTimeStr(endMins));
        setShowModal(true);
      }
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    }

    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
  }, []);

  function handleEventResizeStart(e: React.MouseEvent, item: ScheduleItem) {
    e.preventDefault(); e.stopPropagation();
    const origEndMins = getItemEndMins(item);
    resizingRef.current = {
      id: item.id, startY: e.clientY,
      origEndMins, currentEndMins: origEndMins,
      date: item.date, startTime: item.startTime,
      title: item.title, category: item.category, description: item.description,
    };
    function onMove(ev: MouseEvent) {
      const data = resizingRef.current; if (!data) return;
      const deltaSlots = Math.round((ev.clientY - data.startY) / SLOT_H);
      const startMins = toMins(data.startTime);
      const newEndMins = Math.max(startMins + 30, Math.min(data.origEndMins + deltaSlots * 30, 24 * 60));
      data.currentEndMins = newEndMins;
      setDaySchedules(prev => prev.map(s => s.id === data.id ? { ...s, endTime: minsToTimeStr(newEndMins) } : s));
    }
    async function onUp() {
      const data = resizingRef.current; if (!data) return;
      resizingRef.current = null;
      try { await scheduleService.update(data.id, { date: data.date, startTime: data.startTime, endTime: minsToTimeStr(data.currentEndMins), title: data.title, category: data.category, description: data.description }); }
      catch { /* no-op */ }
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    }
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }

  // Calendar
  const firstDay = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const MONTH_NAMES = ['1월','2월','3월','4월','5월','6월','7월','8월','9월','10월','11월','12월'];
  const DAY_NAMES   = ['일','월','화','수','목','금','토'];
  const cells: (number | null)[] = [...Array(firstDay).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7 !== 0) cells.push(null);

  // Now (red line)
  const nowMins = today.getHours() * 60 + today.getMinutes();
  const nowTop = (nowMins / 30) * SLOT_H;

  return (
    <div className="flex-1 flex overflow-hidden" style={{ background: 'var(--bg-0)' }}>

      {/* ── 좌측: 달력 ── */}
      <div className="w-72 flex-shrink-0 flex flex-col overflow-hidden"
        style={{ borderRight: '1px solid var(--border-1)' }}>

        {/* 헤더 */}
        <div style={{
          padding: '14px 16px 10px',
          background: 'var(--bg-1)',
          borderBottom: '1px solid var(--border-1)',
        }}>
          <div className="flex items-center justify-between mb-4">
            <button onClick={prevMonth} className="text-text-3 hover:text-text-1 transition-colors p-1 rounded-lg hover:bg-white-5">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
              </svg>
            </button>
            <div className="flex items-center gap-2">
              <span style={{ color: 'var(--text-1)', fontWeight: 600, fontSize: 13 }}>{viewYear}년 {MONTH_NAMES[viewMonth]}</span>
              {(viewYear !== today.getFullYear() || viewMonth !== today.getMonth()) && (
                <button
                  onClick={() => { setViewYear(today.getFullYear()); setViewMonth(today.getMonth()); setSelectedDate(todayKey); }}
                  style={{ fontSize: 9, padding: '1px 6px', borderRadius: 'var(--r-sm)', background: 'var(--accent-bg)', color: 'var(--accent)', border: 'none', cursor: 'pointer' }}
                >오늘</button>
              )}
            </div>
            <button onClick={nextMonth} className="text-text-3 hover:text-text-1 transition-colors p-1 rounded-lg hover:bg-white-5">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          </div>

          <div className="grid grid-cols-7 mb-1">
            {DAY_NAMES.map((d, i) => (
              <div key={d} style={{ textAlign: 'center', fontSize: 10, fontWeight: 500, color: i === 0 ? 'var(--danger)' : i === 6 ? 'var(--accent)' : 'var(--text-3)' }}>
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-y-0.5">
            {cells.map((day, idx) => {
              if (day === null) return <div key={`e-${idx}`} />;
              const dateKey = toDateKey(viewYear, viewMonth, day);
              const isToday    = dateKey === todayKey;
              const isSelected = dateKey === selectedDate;
              const hasItems   = (monthSchedules[dateKey]?.length ?? 0) > 0;
              const col = idx % 7;
              return (
                <button
                  key={dateKey}
                  onClick={() => setSelectedDate(dateKey)}
                  className="relative flex flex-col items-center py-1 rounded-lg transition-colors"
                  style={{
                    background: isSelected ? 'var(--accent)' : isToday ? 'var(--accent-bg)' : 'transparent',
                    color: isSelected ? 'var(--on-accent)' : isToday ? 'var(--accent)' : col === 0 ? 'var(--danger)' : col === 6 ? 'var(--accent)' : 'var(--text-2)',
                  }}
                >
                  <span style={{ fontSize: 11, fontWeight: isToday ? 700 : 400 }}>{day}</span>
                  {hasItems && !isSelected && (
                    <span style={{ width: 4, height: 4, borderRadius: 'var(--r-full)', background: 'var(--accent)', marginTop: 1 }} />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* 월 통계 */}
        <div style={{ padding: '12px 16px' }}>
          <div style={{
            borderRadius: 'var(--r-md)', padding: 12,
            background: 'var(--bg-2)',
            border: '1px solid var(--border-1)',
          }}>
            <div style={{ color: 'var(--text-3)', fontSize: 10, marginBottom: 8 }}>{MONTH_NAMES[viewMonth]} 통계</div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div>
                <div className="tabular" style={{ color: 'var(--text-1)', fontWeight: 'var(--fw-title-sm)', fontSize: 'var(--fs-title-sm)' }}>{Object.values(monthSchedules).flat().length}</div>
                <div style={{ color: 'var(--text-3)', fontSize: 9 }}>총 일정</div>
              </div>
              <div>
                <div className="tabular" style={{ color: 'var(--text-1)', fontWeight: 'var(--fw-title-sm)', fontSize: 'var(--fs-title-sm)' }}>{Object.values(monthSchedules).filter(v => v.length > 0).length}</div>
                <div style={{ color: 'var(--text-3)', fontSize: 9 }}>일정 있는 날</div>
              </div>
              <div>
                <div className="tabular" style={{ color: 'var(--text-1)', fontWeight: 'var(--fw-title-sm)', fontSize: 'var(--fs-title-sm)' }}>{Object.values(monthSchedules).flat().filter(s => s.category === 'Meeting').length}</div>
                <div style={{ color: 'var(--text-3)', fontSize: 9 }}>미팅</div>
              </div>
            </div>
          </div>
        </div>

        {/* 오늘 일정 미니 리스트 */}
        <div className="flex-1 overflow-y-auto" style={{ padding: '0 16px 16px' }}>
          {daySchedules.length > 0 && (
            <div style={{ color: 'var(--text-3)', fontSize: 10, fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', marginBottom: 8 }}>
              {new Date(selectedDate + 'T00:00:00').toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}
            </div>
          )}
          <div className="space-y-1.5">
            {daySchedules.map(item => {
              const c = CATEGORY_BG[item.category] ?? CATEGORY_BG.Other;
              return (
                <div key={item.id} style={{
                  borderRadius: 'var(--r-sm)', padding: '6px 8px',
                  background: c.bg, border: `1px solid ${c.border}`,
                  display: 'flex', alignItems: 'center', gap: 6,
                }}>
                  <span style={{ fontSize: 10, fontWeight: 600, fontFamily: 'var(--mono)', color: 'var(--text-2)', flexShrink: 0 }}>{item.startTime}</span>
                  <span style={{ fontSize: 11, color: c.text, fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── 우측: 24h 타임라인 ── */}
      <div className="flex-1 flex flex-col overflow-hidden">

        {/* 헤더 */}
        <div style={{
          height: 52, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 20px', flexShrink: 0,
          background: 'var(--bg-1)',
          borderBottom: '1px solid var(--border-1)',
        }}>
          <div>
            <div style={{ color: 'var(--text-1)', fontWeight: 700, fontSize: 14, letterSpacing: '-0.01em' }}>
              {new Date(selectedDate + 'T00:00:00').toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}
            </div>
            <div style={{ color: 'var(--text-3)', fontSize: 11, marginTop: 1 }}>
              {daySchedules.length}개 일정
            </div>
          </div>
          <button
            onClick={() => { setNewStartTime('09:00'); setNewEndTime('10:00'); setShowModal(true); }}
            style={{
              padding: '6px 14px', borderRadius: 'var(--r-sm)', fontSize: 12, fontWeight: 600,
              background: 'var(--accent-bg)', border: '1px solid var(--accent-border)',
              color: 'var(--accent)', cursor: 'pointer',
            }}
          >+ 일정 추가</button>
        </div>

        {/* 타임라인 */}
        <div ref={timelineRef} className="flex-1 overflow-y-auto" style={{ position: 'relative' }}>
          <div
            style={{ position: 'relative', height: 48 * SLOT_H, userSelect: 'none' }}
            onMouseDown={handleTimelineMouseDown}
          >
            {/* 시간 레이블 + 슬롯 그리드 */}
            {Array.from({ length: 48 }, (_, slot) => {
              const hour = Math.floor(slot / 2);
              const isHour = slot % 2 === 0;
              const top = slot * SLOT_H;
              return (
                <div key={slot} style={{ position: 'absolute', top, left: 0, right: 0, height: SLOT_H, display: 'flex', alignItems: 'flex-start' }}>
                  {/* hour label */}
                  <div style={{ width: 48, flexShrink: 0, paddingTop: isHour ? 3 : 0, paddingRight: 8, textAlign: 'right' }}>
                    {isHour && (
                      <span style={{ fontSize: 10, color: 'var(--text-3)', fontFamily: 'var(--mono)', fontWeight: 500 }}>
                        {String(hour).padStart(2,'0')}
                      </span>
                    )}
                  </div>
                  {/* grid line */}
                  <div style={{
                    flex: 1, height: '100%',
                    borderTop: isHour ? '1px solid var(--border-1)' : '1px solid var(--white-3)',
                    position: 'relative',
                  }} />
                </div>
              );
            })}

            {/* Drag preview */}
            {dragPreview && (() => {
              const top  = dragPreview.startSlot * SLOT_H;
              const h    = (dragPreview.currentSlot - dragPreview.startSlot + 1) * SLOT_H;
              return (
                <div style={{
                  position: 'absolute', top, left: 56, right: 8, height: h, zIndex: 2,
                  background: 'var(--accent-bg)', border: '1.5px dashed var(--accent-border)',
                  borderRadius: 'var(--r-sm)', pointerEvents: 'none',
                }} />
              );
            })()}

            {/* Now indicator */}
            {selectedDate === todayKey && (
              <div style={{ position: 'absolute', top: nowTop, left: 48, right: 0, height: 1, background: 'var(--accent)', zIndex: 5, opacity: 0.8 }}>
                <div style={{ position: 'absolute', left: -4, top: -3, width: 7, height: 7, borderRadius: 'var(--r-full)', background: 'var(--accent)' }} />
              </div>
            )}

            {/* Event blocks */}
            {daySchedules.map(item => {
              const startMins = toMins(item.startTime);
              const endMins   = getItemEndMins(item);
              const top  = (startMins / 30) * SLOT_H;
              const h    = Math.max(SLOT_H, ((endMins - startMins) / 30) * SLOT_H);
              const c    = CATEGORY_BG[item.category] ?? CATEGORY_BG.Other;
              return (
                <div
                  key={item.id}
                  data-event-block="true"
                  style={{
                    position: 'absolute', top: top + 2, left: 56, right: 8,
                    height: h - 4, zIndex: 4,
                    background: c.bg, border: `1px solid ${c.border}`,
                    borderRadius: 'var(--r-sm)', padding: '4px 8px',
                    display: 'flex', flexDirection: 'column',
                    cursor: 'default',
                    transition: 'border-color var(--dur-1) var(--ease)',
                  }}
                  onMouseEnter={e => (e.currentTarget as HTMLElement).style.borderColor = 'var(--border-2)'}
                  onMouseLeave={e => (e.currentTarget as HTMLElement).style.borderColor = c.border}
                >
                  <div className="flex items-start justify-between gap-1 flex-1 min-h-0">
                    <div className="flex-1 min-w-0 flex flex-col justify-between h-full">
                      <div style={{ fontSize: 11, fontWeight: 600, color: c.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.title}
                      </div>
                      {h >= SLOT_H * 2 && (
                        <div style={{ fontSize: 9, color: 'var(--text-3)', fontFamily: 'var(--mono)' }}>
                          {item.startTime}{item.endTime ? ` – ${item.endTime}` : ''}
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => handleDelete(item.id)}
                      style={{
                        flexShrink: 0, opacity: 0, transition: 'opacity 0.15s', padding: 1,
                        background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-3)',
                        fontSize: 10, lineHeight: 1,
                      }}
                      onMouseEnter={e => (e.currentTarget as HTMLElement).style.opacity = '1'}
                      onMouseLeave={e => (e.currentTarget as HTMLElement).style.opacity = '0'}
                    >
                      <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                  {/* Resize handle */}
                  <div
                    onMouseDown={(e) => handleEventResizeStart(e, item)}
                    style={{
                      position: 'absolute', bottom: 0, left: 0, right: 0, height: 6,
                      cursor: 'ns-resize', borderRadius: '0 0 var(--r-sm) var(--r-sm)',
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Modal */}
      {showModal && (
        <AddEventModal
          startTime={newStartTime}
          endTime={newEndTime}
          onConfirm={handleAddEvent}
          onClose={() => setShowModal(false)}
        />
      )}
    </div>
  );
}
