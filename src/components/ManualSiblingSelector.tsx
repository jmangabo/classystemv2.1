import React, { useState, useEffect, useMemo, useRef } from 'react';
import { collection, collectionGroup, getDocs, doc, updateDoc, arrayUnion, arrayRemove } from 'firebase/firestore';
import { db } from '../firebase';
import { Search, Plus, X, Users, Loader2, CloudLightning } from 'lucide-react';
import { Student, Section } from '../types';

const getGradeWeight = (g: string | number | undefined | null): number => {
  if (!g) return 0;
  const s = String(g).trim().toLowerCase();
  if (s === 'kinder' || s === 'kindergarten') return 0;
  const val = parseInt(s, 10);
  return isNaN(val) ? 0 : val;
};

// Local record that also carries the Firestore document path so reciprocal writes
// can resolve learners living in sections the adviser cannot directly browse.
type SelectorStudent = Student & { refPath?: string };

interface ManualSiblingSelectorProps {
  siblingIds: string[];
  onChange: (newIds: string[]) => void;
  sections: Section[];
  currentStudentId?: string | null;
  currentGradeLevel?: string | number | null;
  currentSectionId?: string | null;
  // Learners already loaded by the host screen; merged so linked tags render even
  // when the Firestore directory fetch has not resolved that document yet.
  knownStudents?: Student[];
  // Read-only mode: tags (badges) remain visible for all roles; add/remove controls
  // are hidden for users without manage permission.
  readOnly?: boolean;
}

const displayStudentName = (s: any): string => {
  if (s?.name && String(s.name).trim()) return String(s.name).trim();
  const last = (s?.lastName || '').toString().trim();
  const first = (s?.firstName || '').toString().trim();
  if (last && first) return `${last}, ${first}`;
  if (first || last) return first || last;
  return 'Linked Learner';
};

const gradeLabel = (g: any): string => {
  if (g === undefined || g === null || g === '') return 'Grade N/A';
  const raw = String(g).trim();
  if (/kinder|kindergarten/i.test(raw)) return 'Kinder';
  if (getGradeWeight(g) === 0) return 'Kinder';
  return `Grade ${raw}`;
};

export function ManualSiblingSelector({
  siblingIds,
  onChange,
  sections,
  currentStudentId,
  currentGradeLevel,
  currentSectionId,
  knownStudents = [],
  readOnly = false
}: ManualSiblingSelectorProps) {
  const [allStudents, setAllStudents] = useState<SelectorStudent[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const fetchAllStudents = async () => {
      setLoading(true);
      try {
        // 1. Students under the sections this user can see directly.
        const sectionPromises = (sections || []).map(async (sec) => {
          const sSnap = await getDocs(collection(db, `sections/${sec.id}/students`));
          return sSnap.docs.map(d => ({
            id: d.id,
            ...d.data(),
            sectionId: sec.id,
            sectionName: sec.name,
            gradeLevel: sec.gradeLevel,
            refPath: d.ref.path
          } as SelectorStudent));
        });
        const scopedResults = await Promise.all(sectionPromises);
        const scoped: SelectorStudent[] = scopedResults.flat();

        // 2. Cross-section fallback (collection group): advisers usually only see
        // their own sections, while siblings often enroll in other sections.
        // Without this fallback, Manual Sibling Linkage cannot be reflected for advisers.
        let groupStudents: SelectorStudent[] = [];
        try {
          const groupSnap = await getDocs(collectionGroup(db, 'students'));
          const schoolId = (sections || [])[0]?.schoolId;
          groupStudents = groupSnap.docs
            .map(d => {
              const pathParts = d.ref.path.split('/'); // sections/{sectionId}/students/{studentId}
              const sectionId = pathParts[1];
              const data: any = d.data();
              if (schoolId && data.schoolId && data.schoolId !== schoolId) return null;
              const secMeta = (sections || []).find(s => s.id === sectionId);
              return {
                id: d.id,
                ...data,
                sectionId,
                sectionName: secMeta?.name,
                gradeLevel: secMeta?.gradeLevel ?? data.gradeLevel ?? 0,
                refPath: d.ref.path
              } as SelectorStudent;
            })
            .filter((s): s is SelectorStudent => s !== null);
        } catch (groupErr) {
          console.warn("Cross-section sibling lookup unavailable (index/rules); using visible sections only.", groupErr);
        }

        // Merge duplicates: scoped records carry richer section metadata.
        // Host-loaded knownStudents guarantee every linked tag can render.
        const byId = new Map<string, SelectorStudent>();
        [...groupStudents, ...scoped, ...(knownStudents as SelectorStudent[])].forEach(s => {
          if (!s || !s.id) return;
          byId.set(s.id, { ...(byId.get(s.id) || {}), ...s });
        });

        if (active) {
          setAllStudents([...byId.values()]);
          setLoading(false);
        }
      } catch (err) {
        console.error("Error fetching all students for sibling auto/manual-matching:", err);
        if (active) {
          const fallback = (knownStudents as SelectorStudent[]).filter(Boolean);
          setAllStudents(fallback);
          setLoading(false);
        }
      }
    };

    fetchAllStudents();
    return () => {
      active = false;
    };
  }, [sections, knownStudents]);

  // Click outside to close dropdown
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Every linked id renders as a tag; unresolved records fall back to a stub chip
  // so a sibling tag never disappears simply because its document did not load.
  const linkedTags = useMemo(() => {
    if (!siblingIds) return [];
    return siblingIds.map(id => allStudents.find(s => s.id === id) || ({ id }) as SelectorStudent);
  }, [allStudents, siblingIds]);

  // Candidates that can be manually linked as a sibling (excluding self and already linked).
  // Any grade level can be tagged so advisers of lower-grade sections can also link older siblings;
  // PTA waiver eligibility still resolves automatically by grade weight.
  const candidates = useMemo(() => {
    return allStudents.filter(s => {
      if (currentStudentId && s.id === currentStudentId) return false;
      if (siblingIds && siblingIds.includes(s.id)) return false;

      const q = searchQuery.toLowerCase().trim();
      if (!q) return false;

      const nameVal = (s.name || "").toLowerCase();
      const lrnVal = (s.lrn || "").toLowerCase();
      const lastNameVal = (s.lastName || "").toLowerCase();
      const firstNameVal = (s.firstName || "").toLowerCase();

      return nameVal.includes(q) || lrnVal.includes(q) || lastNameVal.includes(q) || firstNameVal.includes(q);
    });
  }, [allStudents, siblingIds, searchQuery, currentStudentId]);

  const handleAdd = async (studentId: string) => {
    if (siblingIds.includes(studentId)) {
      setSearchQuery("");
      setIsDropdownOpen(false);
      return;
    }

    const newIds = [...siblingIds, studentId];
    onChange(newIds);
    setSearchQuery("");
    setIsDropdownOpen(false);

    // Add Learner modal has no persisted id yet; the parent save branch persists siblingIds.
    if (!currentStudentId) return;

    setSyncing(true);
    try {
      const me = allStudents.find(s => s.id === currentStudentId);
      const other = allStudents.find(s => s.id === studentId);
      const meRefPath: string | undefined =
        me?.refPath ||
        (currentSectionId ? `sections/${currentSectionId}/students/${currentStudentId}` : undefined);

      if (!meRefPath) {
        throw new Error("Could not resolve the current learner's document path.");
      }

      // 1. Update current student in db
      await updateDoc(doc(db, meRefPath), {
        siblingIds: newIds,
        excludedSiblingIds: arrayRemove(studentId)
      });

      // 2. Reciprocal back-link on the sibling (cross-section safe via refPath)
      if (other?.refPath) {
        await updateDoc(doc(db, other.refPath), {
          siblingIds: arrayUnion(currentStudentId),
          excludedSiblingIds: arrayRemove(currentStudentId)
        });
      }

      // Force update local cache of allStudents so UI updates instantly
      setAllStudents(prev => prev.map(s => {
        if (s.id === currentStudentId) {
          return {
            ...s,
            siblingIds: newIds,
            excludedSiblingIds: (s.excludedSiblingIds || []).filter(id => id !== studentId)
          };
        }
        if (s.id === studentId) {
          return {
            ...s,
            siblingIds: [...(s.siblingIds || []), currentStudentId],
            excludedSiblingIds: (s.excludedSiblingIds || []).filter(id => id !== currentStudentId)
          };
        }
        return s;
      }));
    } catch (err) {
      console.error("Error setting manual sibling immediately:", err);
    } finally {
      setSyncing(false);
    }
  };

  const handleRemove = async (studentId: string) => {
    const newIds = siblingIds.filter(id => id !== studentId);
    onChange(newIds);

    if (!currentStudentId) return;

    setSyncing(true);
    try {
      const me = allStudents.find(s => s.id === currentStudentId);
      const other = allStudents.find(s => s.id === studentId);
      const meRefPath: string | undefined =
        me?.refPath ||
        (currentSectionId ? `sections/${currentSectionId}/students/${currentStudentId}` : undefined);

      if (!meRefPath) {
        throw new Error("Could not resolve the current learner's document path.");
      }

      // 1. Update current student in db
      await updateDoc(doc(db, meRefPath), {
        siblingIds: newIds,
        excludedSiblingIds: arrayUnion(studentId)
      });

      // 2. Remove reciprocal back-link on the sibling (cross-section safe via refPath)
      if (other?.refPath) {
        await updateDoc(doc(db, other.refPath), {
          siblingIds: arrayRemove(currentStudentId),
          excludedSiblingIds: arrayUnion(currentStudentId)
        });
      }

      // Force update local cache of allStudents
      setAllStudents(prev => prev.map(s => {
        if (s.id === currentStudentId) {
          return {
            ...s,
            siblingIds: newIds,
            excludedSiblingIds: Array.from(new Set([...(s.excludedSiblingIds || []), studentId]))
          };
        }
        if (s.id === studentId) {
          return {
            ...s,
            siblingIds: (s.siblingIds || []).filter(id => id !== currentStudentId),
            excludedSiblingIds: Array.from(new Set([...(s.excludedSiblingIds || []), currentStudentId]))
          };
        }
        return s;
      }));
    } catch (err) {
      console.error("Error removing manual sibling immediately:", err);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4" ref={dropdownRef}>
      {/* Sibling Badge Grid */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-indigo-700 uppercase tracking-widest flex flex-wrap items-center gap-1.5">
          <Users size={14} className="shrink-0" />
          <span>Manual Sibling Linkage ({linkedTags.length})</span>
          <span className="text-[10px] text-indigo-600 font-extrabold normal-case italic">
            (Manually tagged by section advisers or system admin only)
          </span>
          {syncing && (
            <span className="flex items-center gap-1 text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-black animate-pulse transition-all ml-auto shrink-0 shadow-sm border border-emerald-200">
              <CloudLightning size={10} className="text-emerald-600 shrink-0 animate-bounce" />
              <span>SAVED &amp; SYNCED IN REAL-TIME</span>
            </span>
          )}
        </label>

        {loading && linkedTags.length === 0 ? (
          <div className="flex items-center gap-2 text-xs text-slate-400 py-1 font-semibold">
            <Loader2 size={12} className="animate-spin text-indigo-650" />
            <span>Loading sibling list...</span>
          </div>
        ) : linkedTags.length === 0 ? (
          <p className="text-[11px] text-slate-400 font-semibold italic bg-slate-50 border border-slate-150 rounded-xl p-3">
            {readOnly
              ? "No active manual sibling linkages for this learner."
              : "No active manual sibling linkages. Search for other learners below to link them."}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {linkedTags.map(student => (
              <div
                key={student.id}
                className="flex items-center justify-between bg-indigo-50/50 border border-indigo-100 hover:bg-indigo-50 p-2.5 px-3 rounded-xl transition-all shadow-sm"
              >
                <div className="min-w-0 flex flex-col">
                  <span className="text-xs font-bold text-indigo-950 truncate leading-snug">{displayStudentName(student)}</span>
                  <span className="text-[9px] font-bold text-indigo-500 uppercase tracking-wider mt-0.5">
                    {student.lrn ? `LRN: ${student.lrn}` : "No LRN"} • {gradeLabel(student.gradeLevel)} - {student.sectionName || 'N/A'}
                  </span>
                </div>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => handleRemove(student.id)}
                    className="p-1 hover:bg-rose-50 rounded-md text-slate-400 hover:text-rose-600 transition-colors shrink-0 ml-2"
                    title="Remove sibling link"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sibling Search Input — hidden in read-only mode; tags above remain visible */}
      {readOnly ? (
        <p className="text-[10px] text-slate-400 italic bg-slate-50/60 border border-dashed border-slate-200 rounded-xl p-2.5">
          Read-only: contact the section adviser or administrator to add or remove sibling tags.
        </p>
      ) : (
        <div className="relative space-y-1">
          <div className="flex justify-between items-center flex-wrap gap-1">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Search school registry to manually tag sibling</span>
            <span className="text-[9.5px] text-indigo-600 font-extrabold uppercase tracking-wide">
              All grade levels eligible • Links reciprocally
            </span>
          </div>
        <div className="relative">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
            <Search size={14} />
          </div>
          <input
            type="text"
            placeholder="Type other student's name or LRN..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsDropdownOpen(true);
            }}
            onFocus={() => setIsDropdownOpen(true)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-4 py-2.5 focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all outline-none text-xs font-semibold"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => { setSearchQuery(""); setIsDropdownOpen(false); }}
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 transition-colors text-xs font-semibold"
            >
              Clear
            </button>
          )}
        </div>

        {/* Search Results list */}
        {isDropdownOpen && searchQuery.trim() !== "" && (
          <div className="absolute z-[150] w-full bg-white border border-slate-200 rounded-xl shadow-xl max-h-48 overflow-y-auto mt-1 divide-y divide-slate-150">
            {candidates.length === 0 ? (
              <div className="py-3 px-4 text-center text-slate-400 text-xs font-medium">
                No matching or eligible students found
              </div>
            ) : (
              candidates.map(student => {
                const curW = getGradeWeight(currentGradeLevel);
                const candW = getGradeWeight(student.gradeLevel);
                const roleHint = currentGradeLevel
                  ? candW < curW
                    ? 'Lower Grade (Covered)'
                    : candW > curW
                      ? 'Higher Grade (Payer)'
                      : 'Same Grade'
                  : '';
                return (
                  <button
                    key={student.id}
                    type="button"
                    onClick={() => handleAdd(student.id)}
                    className="w-full text-left p-2.5 hover:bg-slate-50 transition-colors flex items-center justify-between group"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="block text-xs font-bold text-slate-700 truncate group-hover:text-indigo-650">{displayStudentName(student)}</span>
                        {roleHint && (
                          <span className={`px-1.5 py-0.2 rounded text-[8.5px] font-black uppercase ${
                            candW < curW ? 'bg-purple-50 text-purple-700' : candW > curW ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'
                          }`}>
                            {roleHint}
                          </span>
                        )}
                      </div>
                      <span className="block text-[9px] text-slate-400 font-semibold mt-0.5 uppercase tracking-wide">
                        {student.lrn ? `LRN: ${student.lrn}` : "No LRN"} • {gradeLabel(student.gradeLevel)} - {student.sectionName || 'N/A'}
                      </span>
                    </div>
                    <div className="bg-slate-100 text-slate-400 p-1 group-hover:bg-indigo-50 group-hover:text-indigo-600 rounded-md transition-colors shrink-0">
                      <Plus size={12} />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
        </div>
      )}
    </div>
  );
}
