import { createPortal, flushSync } from "react-dom";
import { useState } from "react";
import { TimetableGrid, type TimetableGridProps } from "./timetable-grid";

type Props = Pick<TimetableGridProps, "names" | "entries" | "configuration" | "subtitle"> & {
  selected: string;
};

// Render the extra sheets only while the system print dialog is open.
// A portal avoids clipping the timetable inside the application's scroll panes.
export function ClassHandouts({ selected, ...grid }: Props) {
  const [pages, setPages] = useState<string[]>([]);
  function print(ids: string[]) {
    flushSync(() => setPages(ids));
    try {
      window.print();
    } finally {
      setPages([]);
    }
  }
  const scheduled = new Set(grid.entries.map((e) => e.classId));
  const classes = [...grid.names.classes.keys()];
  if (!grid.configuration || !scheduled.has(selected)) return null;
  const complete = classes.every((id) => scheduled.has(id));
  return (
    <div className="mb-2 flex flex-wrap justify-end gap-3 text-xs text-primary">
      <button type="button" onClick={() => print([selected])}>
        Imprimer cette classe
      </button>
      <button
        type="button"
        disabled={!complete}
        className="disabled:opacity-50"
        onClick={() => print(classes)}
      >
        Imprimer toutes les classes ({classes.length})
      </button>
      {!complete && <span className="text-status-warning">Certaines classes n’ont aucun cours.</span>}
      {pages.length > 0 &&
        createPortal(
          <div id="class-handouts">
            <style>{`
            #class-handouts {display:none}
            @media print {
              @page {size:A4 landscape;margin:9mm}
              body > :not(#class-handouts) {display:none !important}
              html,body,#class-handouts {display:block!important;overflow:visible!important;height:auto!important;background:white!important;color:black!important}
              #class-handouts section {break-after:page;break-inside:avoid}
              #class-handouts section:last-child {break-after:auto}
              #class-handouts [role=region] {overflow:visible}
              #class-handouts table {min-width:0!important;width:99%;table-layout:fixed;margin:auto}
              #class-handouts th,#class-handouts td {min-width:0!important;border:1px solid #444;padding:2mm 1mm;position:static}
              #class-handouts caption {font-size:11pt;text-align:center;padding:4mm}
              #class-handouts caption span:first-child {font-size:15pt;line-height:1.4}
              #class-handouts tbody tr {height:24mm}
              #class-handouts button {border:none;min-height:0;padding:1mm}
              #class-handouts button span {font-size:9pt;line-height:1.35}
              #class-handouts button>span:first-child {font-size:10pt}
              #class-handouts thead th div {font-size:9pt;line-height:1.4}
              #class-handouts * {color:black!important;white-space:normal!important;overflow-wrap:anywhere}
              #class-handouts [role=region]>div:last-child {display:none}
            }`}</style>
            {pages.map((id) => (
              <section key={id}>
                <TimetableGrid {...grid} viewMode="class" viewEntityId={id} editable={false} />
              </section>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
