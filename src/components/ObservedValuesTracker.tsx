import { formatStudentName } from "../utils";
import React, { useMemo, useState, useEffect } from 'react';
import { Student, RatedValue } from '../types';
import { ClipboardCheck, Sparkles, MessageSquare } from 'lucide-react';

interface ObservedValuesTrackerProps {
  students: Student[];
  onUpdateValue: (studentId: string, period: number, statementId: string, value: RatedValue) => void;
  globalNumTerms?: number;
}

type ReportingMode = 'term4' | 'term3';

const QUICK_COMMENTS = [
  "Excellent performance! Keep up the good work.",
  "Consistent academic excellence. Highly commendable!",
  "Active in class participation. Well done!",
  "Shows great improvement. Keep striving for excellence.",
  "Very cooperative and well-behaved in all class activities.",
  "Demonstrates strong leadership and critical thinking.",
  "Needs additional guidance in reading and comprehension.",
  "Needs to focus more on completing written works on time.",
  "Quiet and cooperative, but should participate more in discussions."
];

export const ObservedValuesTracker: React.FC<ObservedValuesTrackerProps> = ({ students, onUpdateValue, globalNumTerms }) => {
  const [mode, setMode] = useState<ReportingMode>(globalNumTerms === 4 ? 'term4' : 'term3');
  const [activeCell, setActiveCell] = useState<{ studentId: string; period: number } | null>(null);

  useEffect(() => {
    if (globalNumTerms === 4) setMode('term4');
    else if (globalNumTerms === 3) setMode('term3');
  }, [globalNumTerms]);

  const sortedStudents = useMemo(() => {
    const male = students
      .filter(s => s.sex?.toLowerCase() === 'male')
      .sort((a, b) => a.name.localeCompare(b.name));
    const female = students
      .filter(s => s.sex?.toLowerCase() === 'female')
      .sort((a, b) => a.name.localeCompare(b.name));
    return { male, female };
  }, [students]);

  const periods = mode === 'term4' ? [1, 2, 3, 4] : [1, 2, 3];

  const handleApplySuggestion = (studentId: string, period: number, text: string) => {
    onUpdateValue(studentId, period, 'comment', text);
  };

  const renderStudentTable = (studentList: Student[], title: string, accent: 'blue' | 'rose') => {
    if (studentList.length === 0) return null;

    const headerStyle =
      accent === 'blue'
        ? 'border-blue-200/80 bg-blue-50/80 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300'
        : 'border-rose-200/80 bg-rose-50/80 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300';

    return (
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className={`flex items-center justify-between border-b px-4 py-2.5 text-xs font-semibold ${headerStyle}`}>
          <span>{title}</span>
          <span className="tabular-nums opacity-80">{studentList.length} learners</span>
        </div>
        <div className="max-h-[70vh] overflow-x-auto custom-scrollbar">
          <table className="w-full min-w-[780px] border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-800">
              <tr className="border-b border-slate-200 dark:border-slate-700">
                <th className="w-60 border-r border-slate-200 px-4 py-2.5 text-xs font-medium text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  Learner Name
                </th>
                {periods.map(p => (
                  <th key={`hdr-p-${p}`} className="border-r border-slate-200 px-4 py-2.5 text-center text-xs font-medium text-slate-500 last:border-r-0 dark:border-slate-700 dark:text-slate-400">
                    Term {p} Remarks
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {studentList.map((student, sIdx) => (
                <tr key={`${student.id}-${sIdx}`} className="transition-colors hover:bg-slate-50/60 dark:hover:bg-slate-800/30">
                  <td className="w-60 border-r border-slate-200 px-4 py-4 align-top dark:border-slate-800">
                    <div className="flex flex-col gap-1">
                      <span className="text-sm font-medium text-slate-900 dark:text-white">
                        {formatStudentName(student)}
                      </span>
                      {student.status === 'Dropped Out' && (
                        <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                          Dropped {student.dropoutDate ? `(${((d: any) => { try { const dt = new Date(d?.seconds ? d.seconds * 1000 : (typeof d?.toDate === 'function' ? d.toDate() : d)); return isNaN(dt.getTime()) ? (() => 'Unknown Date') : dt.toLocaleDateString.bind(dt); } catch { return () => 'Unknown Date'; } })(student.dropoutDate)(undefined, { month: 'short' })})` : ''}
                        </span>
                      )}
                      {student.status === 'Transferred Out' && (
                        <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                          Transferred {student.dropoutDate ? `(${((d: any) => { try { const dt = new Date(d?.seconds ? d.seconds * 1000 : (typeof d?.toDate === 'function' ? d.toDate() : d)); return isNaN(dt.getTime()) ? (() => 'Unknown Date') : dt.toLocaleDateString.bind(dt); } catch { return () => 'Unknown Date'; } })(student.dropoutDate)(undefined, { month: 'short' })})` : ''}
                        </span>
                      )}
                    </div>
                  </td>
                  {periods.map(p => {
                    const comment = student.observedValues?.[p]?.['comment'] || '';
                    const isFocused = activeCell?.studentId === student.id && activeCell?.period === p;
                    return (
                      <td key={`${student.id}-p-${p}`} className="border-r border-slate-100 p-3 align-top last:border-r-0 dark:border-slate-800">
                        <textarea
                          value={comment}
                          onChange={(e) => onUpdateValue(student.id, p, 'comment', e.target.value)}
                          onFocus={() => setActiveCell({ studentId: student.id, period: p })}
                          placeholder={`Enter Term ${p} remarks...`}
                          rows={4}
                          className="min-h-[88px] w-full resize-y rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs leading-relaxed text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-500/15 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:placeholder:text-slate-400 dark:focus:border-indigo-400 dark:focus:bg-slate-900 custom-scrollbar"
                        />
                        {isFocused && (
                          <div className="mt-2 flex max-w-sm flex-wrap gap-1.5 rounded-lg border border-indigo-200/80 bg-indigo-50/60 p-2 dark:border-indigo-900 dark:bg-indigo-950/40">
                            <span className="mb-0.5 flex w-full items-center gap-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                              <Sparkles size={11} /> Quick remarks
                            </span>
                            {QUICK_COMMENTS.map((qc, qIdx) => (
                              <button
                                key={`qc-${qIdx}`}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                }}
                                onClick={() => handleApplySuggestion(student.id, p, qc)}
                                className="max-w-[180px] cursor-pointer truncate rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:border-indigo-600 hover:bg-indigo-600 hover:text-white dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-indigo-500 dark:hover:bg-indigo-600 dark:hover:text-white"
                                title={qc}
                              >
                                {qc}
                              </button>
                            ))}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 dark:bg-slate-950 dark:text-slate-100">
      <div className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6 sm:py-6 lg:px-8">
        {/* Unified Workspace Header */}
        <div className="rounded-xl border border-slate-200/90 bg-white px-5 py-4 dark:border-slate-800 dark:bg-slate-900 print:hidden">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-indigo-200/80 bg-indigo-50 text-indigo-600 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-400">
                <MessageSquare size={18} />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                  Learner feedback
                </p>
                <h2 className="truncate text-lg font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-xl">
                  Teacher Remarks
                </h2>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                  Record quarterly comments and feedback for learner report cards
                </p>
              </div>
            </div>

            <div className="flex w-fit shrink-0 items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setMode('term4')}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  mode === 'term4'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                4 Terms
              </button>
              <button
                type="button"
                onClick={() => setMode('term3')}
                className={`cursor-pointer whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  mode === 'term3'
                    ? 'bg-white text-indigo-700 shadow-xs dark:bg-slate-900 dark:text-indigo-400'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                3 Terms
              </button>
            </div>
          </div>
        </div>

        {sortedStudents.male.length === 0 && sortedStudents.female.length === 0 ? (
          <div className="rounded-xl border border-slate-200/90 bg-white px-6 py-14 text-center dark:border-slate-800 dark:bg-slate-900">
            <ClipboardCheck size={24} className="mx-auto mb-3 text-slate-400" />
            <p className="text-sm font-semibold text-slate-900 dark:text-white">No learners available</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Enroll learners in this section to record remarks.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {renderStudentTable(sortedStudents.male, 'Male Learners', 'blue')}
            {renderStudentTable(sortedStudents.female, 'Female Learners', 'rose')}
          </div>
        )}
      </div>
    </div>
  );
};
