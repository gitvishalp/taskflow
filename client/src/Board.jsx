import {
  DndContext, DragOverlay, KeyboardSensor, MouseSensor, TouchSensor, pointerWithin, rectIntersection,
  useDraggable, useDroppable, useSensor, useSensors,
} from '@dnd-kit/core';
import { useInfiniteQuery } from '@tanstack/react-query';
import { MessageSquare } from './icons.js';
import { useState } from 'react';
import { api, queryString } from './api.js';
import { STATUSES, TYPES } from './lib.js';
import { Avatar, Due, Load, Priority } from './ui.jsx';
import { useMoveTask } from './useMoveTask.js';

const ORDER = Object.keys(STATUSES);
const EMPTY = { PENDING: 'Nothing waiting to start', IN_PROGRESS: 'Drag a task here when you start it', COMPLETED: 'Drag a task here when it is done' };

// Left and right arrows jump a whole column while a card is picked up with the keyboard.
function columnKeys(event, { context, currentCoordinates }) {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.code];
  if (!step) return undefined;
  event.preventDefault();
  const at = ORDER.indexOf(context.over?.id ?? context.active?.data.current.task.status);
  const target = context.droppableRects.get(ORDER[at + step]);
  return target ? { x: target.left + 8, y: target.top + 44 } : currentCoordinates;
}
const collision = (args) => { const hit = pointerWithin(args); return hit.length ? hit : rectIntersection(args); };

function CardBody({ task, person }) {
  return (
    <>
      <div className="card-top"><span className="type">{TYPES[task.type] ?? task.type}</span><Priority value={task.priority} /></div>
      <p className="card-title">{task.title}</p>
      <div className="card-foot">
        <Due task={task} />
        {task.commentCount > 0 && <span className="comments" aria-label={`${task.commentCount} comments`}><MessageSquare size={13} aria-hidden />{task.commentCount}</span>}
        <span className="who"><span className="who-name">{person === 'creatorName' && 'from '}{task[person]}</span><Avatar name={task[person]} size={20} /></span>
      </div>
    </>
  );
}

function Card({ task, person, onOpen }) {
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: task.id, data: { task } });
  return (
    <article
      ref={setNodeRef} {...attributes} {...listeners} aria-roledescription="task card"
      className={`card ${isDragging ? 'ghost' : ''}`} onClick={() => onOpen(task.id)}
      onKeyDown={(e) => { listeners.onKeyDown(e); if (e.key === 'Enter' && !isDragging) onOpen(task.id); }}
    >
      <CardBody task={task} person={person} />
    </article>
  );
}

function Column({ status, filters, person, onOpen }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const list = useInfiniteQuery({
    queryKey: ['tasks', 'column', status, filters],
    queryFn: ({ pageParam }) => api('GET', `/tasks${queryString({ ...filters, status, page: pageParam })}`),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
  });
  return (
    <section ref={setNodeRef} className={`column ${status} ${isOver ? 'over' : ''}`} aria-label={STATUSES[status]}>
      <header><i /><h2>{STATUSES[status]}</h2><span className="n">{list.data?.pages[0].total ?? ''}</span></header>
      <div className="cards">
        <Load query={list}>
          {({ pages }) => {
            // A task can shift between pages while they load, so keep the first copy.
            const tasks = [...new Map(pages.flatMap((p) => p.tasks).reverse().map((t) => [t.id, t])).values()].reverse();
            return (
              <>
                {tasks.map((t) => <Card key={t.id} task={t} person={person} onOpen={onOpen} />)}
                {!tasks.length && <p className="column-empty">{EMPTY[status]}</p>}
                {list.hasNextPage && <button className="btn small" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>Show more</button>}
              </>
            );
          }}
        </Load>
      </div>
    </section>
  );
}

export default function Board({ filters, person, onOpen }) {
  const move = useMoveTask();
  const [dragged, setDragged] = useState(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: columnKeys, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }),
  );
  const name = (x) => x?.data.current?.task.title;
  return (
    <DndContext
      sensors={sensors} collisionDetection={collision}
      accessibility={{
        screenReaderInstructions: { draggable: 'Press Enter to open. Press Space to pick up, left and right arrows to change column, Space to drop, Escape to cancel.' },
        announcements: {
          onDragStart: ({ active }) => `Picked up ${name(active)}`,
          onDragOver: ({ over }) => over && `Over ${STATUSES[over.id]}`,
          onDragEnd: ({ active, over }) => (over ? `${name(active)} dropped in ${STATUSES[over.id]}` : 'Dropped, nothing changed'),
          onDragCancel: () => 'Move cancelled',
        },
      }}
      onDragStart={({ active }) => setDragged(active.data.current.task)}
      onDragCancel={() => setDragged(null)}
      onDragEnd={({ active, over }) => {
        setDragged(null);
        const { task } = active.data.current;
        if (over && over.id !== task.status) move.mutate({ task, status: over.id });
      }}
    >
      <div className="board">
        {ORDER.map((s) => <Column key={s} status={s} filters={filters} person={person} onOpen={onOpen} />)}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged && <article className="card lifted"><CardBody task={dragged} person={person} /></article>}
      </DragOverlay>
    </DndContext>
  );
}
