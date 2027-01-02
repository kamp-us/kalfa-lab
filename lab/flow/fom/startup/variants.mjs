function mapChildren(frames, change) {
  return frames.map((frame, index) => ({
    ...frame,
    children: Object.fromEntries(Object.entries(frame.children).map(([role, child]) =>
      [role, change(child, role, index)])),
  }));
}

function reorder(value) {
  if (Array.isArray(value)) return value.map(reorder);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reorder(item)]));
}

export const variants = [
  {
    name: 'repair shares the feedback notebook',
    valid: false,
    change: (frames, steps) => mapChildren(frames, (child, role, index) =>
      role === 'repair' ? { ...child, notebook: frames[index].children.pr.notebook } : child),
  },
  {
    name: 'repair restarts on every successful reopen',
    valid: false,
    change(frames, steps) {
      const births = new Map();
      return mapChildren(frames, (child, role, index) => {
        if (role !== 'repair') return child;
        const { room } = steps[index];
        if (frames[index].accepted) births.set(room, index);
        return { ...child, notebook: `${child.notebook}-${births.get(room)}` };
      });
    },
  },
  {
    name: 'verifier opens a different repository',
    valid: false,
    change: (frames, steps) => mapChildren(frames, (child, role) =>
      role === 'verifier' ? { ...child, args: { repository: `${child.args.repository}/mirror` } } : child),
  },
  {
    name: 'intent lost at the patcher boundary',
    valid: false,
    change: (frames, steps) => frames.map(frame => ({
      ...frame, reviews: frame.reviews.map(review => ({ ...review, intent: '' })),
    })),
  },
  {
    name: 'scope widened to include descendants',
    valid: false,
    change: (frames, steps) => frames.map(frame => ({
      ...frame, reviews: frame.reviews.map(review => ({ ...review, scope: `${review.scope}/all` })),
    })),
  },
  {
    name: 'only the latest request survives',
    valid: false,
    change: (frames, steps) => frames.map(frame => ({ ...frame, reviews: frame.reviews.slice(-1) })),
  },
  {
    name: 'comment handler registered twice',
    valid: false,
    change: (frames, steps) => frames.map(frame => ({
      ...frame, reviews: frame.reviews.flatMap(review => [review, { ...review }]),
    })),
  },
  {
    name: 'scope-only changes silently accepted on reopen',
    valid: false,
    change(frames, steps) {
      const originals = new Map();
      return frames.map((frame, index) => {
        const { room, args } = steps[index];
        if (!originals.has(room)) originals.set(room, args);
        const original = originals.get(room);
        return args.repository === original.repository && args.intent === original.intent
          ? { ...frame, accepted: true } : frame;
      });
    },
  },
  {
    name: 'opaque notebook relabeling',
    valid: true,
    change: (frames, steps) => mapChildren(frames, child => ({ ...child, notebook: `book-${child.notebook}` })),
  },
  {
    name: 'reversed object key order',
    valid: true,
    change: (frames, steps) => reorder(frames),
  },
];
