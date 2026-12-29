import { RotateCw, Trash2 } from "lucide-react";
import { useEffect } from "react";
import { create } from "zustand";
import { CATALOG } from "./catalog.ts";
import { membersOf, office, saveLayout } from "./office.ts";
import { firstLayout, FLOOR, type Item } from "./world.ts";

// Moving the furniture, for admins: a draft only they see, until they save it.

type Editing = { draft: Item[] | null; chosen: string | null; held: { id: string; dx: number; dz: number } | null; members: { userId: string; handle: string }[] };
export const useEditor = create<Editing>(() => ({ draft: null, chosen: null, held: null, members: [] }));
const { setState: set } = useEditor;
const change = (id: string, next: Partial<Item>) => set((s) => ({ draft: s.draft!.map((item) => (item.id === id ? { ...item, ...next } : item)) }));
const STEP = 0.1;
const snap = (value: number, most: number) => Math.round(Math.min(most - 0.3, Math.max(0.3, value)) / STEP) * STEP;

/** A box to take hold of around each piece, and a floor to put it down on. */
function InScene() {
  const { draft, chosen, held } = useEditor();
  // Let go of anywhere, off the floor or over a card, is let go.
  useEffect(() => {
    const drop = () => set({ held: null });
    addEventListener("pointerup", drop);
    return () => removeEventListener("pointerup", drop);
  }, []);
  if (!draft) return null;
  return (
    <>
      {draft.map((item) => {
        const kind = CATALOG[item.kind];
        if (!kind) return null;
        const [w, d] = kind.size;
        const on = chosen === item.id;
        return (
          <mesh key={item.id} position={[item.x, kind.flat ? 0.04 : 0.4, item.z]} rotation-y={(item.r * Math.PI) / 2} visible={on}
            onPointerDown={(event) => (event.stopPropagation(), set({ chosen: item.id, held: { id: item.id, dx: item.x - event.point.x, dz: item.z - event.point.z } }))}>
            <boxGeometry args={[w + 0.12, kind.flat ? 0.06 : 0.86, d + 0.12]} />
            <meshBasicMaterial color="#5d5cf5" transparent opacity={0.25} depthWrite={false} />
          </mesh>
        );
      })}
      <mesh position={[FLOOR.w / 2, 0.015, FLOOR.d / 2]} rotation-x={-Math.PI / 2} visible={false}
        onPointerDown={() => set({ chosen: null })}
        onPointerMove={(event) => held && change(held.id, { x: snap(event.point.x + held.dx, FLOOR.w), z: snap(event.point.z + held.dz, FLOOR.d) })}>
        <planeGeometry args={[FLOOR.w * 3, FLOOR.d * 3]} />
      </mesh>
    </>
  );
}

function Bar() {
  const { draft, chosen, members } = useEditor();
  if (!draft) return null;
  const item = draft.find(({ id }) => id === chosen);
  const add = (kind: string) => {
    const id = `${kind}-${crypto.randomUUID().slice(0, 8)}`;
    set({ draft: [...draft, { id, kind, x: 18.4, z: 6.2, r: 0 }], chosen: id });
  };
  return (
    <div className="card editor">
      <h2>Furnish the office</h2>
      {item ? (
        <div className="piece">
          <b>{CATALOG[item.kind]?.name}</b>
          <button type="button" aria-label="Turn" title="Turn" onClick={() => change(item.id, { r: (item.r + 1) % 4 })}><RotateCw size={16} /></button>
          <button type="button" aria-label="Remove" title="Remove" onClick={() => set({ draft: draft.filter(({ id }) => id !== item.id), chosen: null })}><Trash2 size={16} /></button>
          {item.kind === "desk" && (
            <label>Whose desk
              <select value={item.owner ?? ""} onChange={({ target }) => set({ draft: draft.map((one) => (one.id === item.id ? { ...bare(one), ...(target.value ? { owner: target.value } : {}) } : one.owner === target.value && target.value ? bare(one) : one)) })}>
                <option value="">Anyone's</option>
                {members.map(({ userId, handle }) => <option key={userId} value={userId}>{handle}</option>)}
              </select>
            </label>
          )}
        </div>
      ) : <p>Drag a piece to move it, or add one.</p>}
      <div className="adds">{Object.entries(CATALOG).map(([kind, { name }]) => <button type="button" key={kind} onClick={() => add(kind)}>{name}</button>)}</div>
      <footer>
        <button type="button" onClick={() => set({ draft: firstLayout(), chosen: null })}>Start over</button>
        <button type="button" onClick={stop}>Cancel</button>
        <button type="button" className="main" onClick={() => (void saveLayout(draft), stop())}>Save for everyone</button>
      </footer>
    </div>
  );
}
const bare = ({ owner: _, ...item }: Item): Item => item;
const start = () => {
  set({ draft: office().items, chosen: null });
  void membersOf().then((members) => set({ members }));
};
const stop = () => set({ draft: null, chosen: null });
export const useShown = (items: Item[]) => useEditor((s) => s.draft) ?? items;
export const Editor = { InScene, Bar, start, stop };
