import React, { useMemo, useState } from 'react';
import { 
  AralLearner, 
  AralSession, 
  AralRole,
  AralSchoolInfo,
  AralCompetency
} from './AralData';
import { 
  LayoutDashboard, 
  Users, 
  CheckCircle, 
  Calendar, 
  TrendingUp, 
  AlertTriangle, 
  Bell, 
  BookOpen, 
  GraduationCap, 
  Activity,
  Layers
} from 'lucide-react';
import { 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis, 
  CartesianGrid, 
  Tooltip, 
  ResponsiveContainer, 
  LineChart, 
  Line, 
  Legend, 
  Cell, 
  PieChart, 
  Pie 
} from 'recharts';

interface AralDashboardProps {
  learners: AralLearner[];
  sessions: AralSession[];
  activeRole: AralRole;
  notifications: any[];
  onDismissNotification: (id: string) => void;
  onNavigateToForm: (formId: number, studentId?: string) => void;
  schoolInfo: AralSchoolInfo;
  onUpdateSchool: (info: AralSchoolInfo) => void;
  competencies: AralCompetency[];
  onAddCompetency: (comp: AralCompetency) => void;
  onDeleteCompetency: (id: string) => void;
  selectedSection?: any;
  sections?: any[];
}

export const AralDashboard: React.FC<AralDashboardProps> = ({
  learners,
  sessions,
  activeRole,
  notifications,
  onDismissNotification,
  onNavigateToForm,
  schoolInfo,
  onUpdateSchool,
  competencies,
  onAddCompetency,
  onDeleteCompetency,
  selectedSection = null,
  sections = []
}) => {
  // 1. Core Analytics Calculations
  const stats = useMemo(() => {
    const total = learners.length;
    const identified = learners.filter(l => l.status === 'Identified').length;
    const enrolled = learners.filter(l => l.status === 'Enrolled').length;
    const completed = learners.filter(l => l.status === 'Completed').length;
    const activeSessions = sessions.length;

    // Calculate Average Attendance Percentage across enrolled and completed learners
    const activeLearners = learners.filter(l => l.status === 'Enrolled' || l.status === 'Completed');
    let totalPossibleDays = 0;
    let totalPresentDays = 0;

    activeLearners.forEach(l => {
      const dates = Object.keys(l.attendance || {});
      dates.forEach(d => {
        totalPossibleDays++;
        if (l.attendance[d] === 'Present') {
          totalPresentDays++;
        }
      });
    });

    const avgAttendance = totalPossibleDays > 0 
      ? Math.round((totalPresentDays / totalPossibleDays) * 100) 
      : 0; // Fallback to 0 if no logs

    // Calculate Overall Improvement Rate (Pre-Test vs Post-Test Score difference)
    const testedLearners = learners.filter(l => l.preTestScore > 0 && l.postTestScore > 0);
    let totalPre = 0;
    let totalPost = 0;
    testedLearners.forEach(l => {
      totalPre += l.preTestScore;
      totalPost += l.postTestScore;
    });

    const improvementRate = totalPre > 0 
      ? Math.round(((totalPost - totalPre) / totalPre) * 100) 
      : 0; // Default average improvement to 0

    return {
      total,
      identified,
      enrolled,
      completed,
      activeSessions,
      avgAttendance,
      improvementRate
    };
  }, [learners, sessions]);

  // 2. Chart Data Generation
  // A. Pre/Post Score Comparison
  const improvementChartData = useMemo(() => {
    return learners
      .filter(l => l.status === 'Enrolled' || l.status === 'Completed')
      .slice(0, 5)
      .map(l => ({
        name: `${l.firstName} ${l.lastName.charAt(0)}.`,
        'Pre-Test': l.preTestScore,
        'Post-Test': l.postTestScore,
        Gain: Math.max(0, l.postTestScore - l.preTestScore)
      }));
  }, [learners]);

  // B. Attendance Trend
  const attendanceTrendData = useMemo(() => {
    // Group attendance by date
    const datesMap: { [date: string]: { present: number; total: number } } = {};
    learners.forEach(l => {
      Object.entries(l.attendance || {}).forEach(([date, status]) => {
        if (!datesMap[date]) datesMap[date] = { present: 0, total: 0 };
        datesMap[date].total++;
        if (status === 'Present') datesMap[date].present++;
      });
    });

    return Object.entries(datesMap)
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, d]) => ({
        date: ((d: any) => { try { const dt = new Date(d?.seconds ? d.seconds * 1000 : (typeof d?.toDate === "function" ? d.toDate() : d)); return isNaN(dt.getTime()) ? (() => "Unknown Date") : dt.toLocaleDateString.bind(dt); } catch(e) { return () => "Unknown Date"; } })(date)('en-US', { month: 'short', day: 'numeric' }),
        'Attendance Rate': Math.round((d.present / d.total) * 100)
      }));
  }, [learners]);

  // C. Enrollment Status Pie Chart
  const enrollmentStatusData = useMemo(() => {
    const identified = learners.filter(l => l.status === 'Identified').length;
    const enrolled = learners.filter(l => l.status === 'Enrolled').length;
    const completed = learners.filter(l => l.status === 'Completed').length;
    const dropped = learners.filter(l => l.status === 'Dropped').length;

    return [
      { name: 'Identified', value: identified, color: '#94a3b8' },
      { name: 'Enrolled', value: enrolled, color: '#4f46e5' },
      { name: 'Completed', value: completed, color: '#10b981' },
      { name: 'Dropped', value: dropped, color: '#f43f5e' }
    ];
  }, [learners]);

  // D. Subject Performance Average Scores
  const subjectPerformanceData = useMemo(() => {
    // Dynamically calculate subject performance based on registered learners
    const subjects = ['Reading', 'Mathematics', 'Science'];
    return subjects.map(sub => {
      const subLearners = learners.filter(l => {
        const needsSub = l.learningNeeds?.toLowerCase().includes(sub.toLowerCase()) || 
                          l.initialAssessment?.toLowerCase().includes(sub.toLowerCase());
        return (l.status === 'Enrolled' || l.status === 'Completed') && needsSub;
      });

      const tested = subLearners.filter(l => l.preTestScore > 0 || l.postTestScore > 0);
      let avgPre = 0;
      let avgPost = 0;
      if (tested.length > 0) {
        avgPre = Math.round(tested.reduce((sum, curr) => sum + curr.preTestScore, 0) / tested.length);
        avgPost = Math.round(tested.reduce((sum, curr) => sum + curr.postTestScore, 0) / tested.length);
      }

      const gain = avgPre > 0 ? Math.round(((avgPost - avgPre) / avgPre) * 100) : 0;

      return {
        subject: sub,
        Pre: avgPre,
        Post: avgPost,
        Improvement: gain > 0 ? `${gain}%` : '0%'
      };
    });
  }, [learners]);

  const basicTrackCount = useMemo(
    () => learners.filter(l => (l.program || 'Aral Basic') === 'Aral Basic').length,
    [learners]
  );
  const plusTrackCount = useMemo(
    () => learners.filter(l => l.program === 'Aral Plus').length,
    [learners]
  );
  const attendanceLabel =
    stats.avgAttendance >= 85
      ? 'On target'
      : stats.avgAttendance > 0
      ? 'Below target'
      : 'No logs yet';

  return (
    <div className="space-y-5">
      {/* Section Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200/90 bg-white px-5 py-5 dark:border-slate-800 dark:bg-slate-900 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-indigo-600 dark:text-indigo-400">
            Academic Recovery · {activeRole}
          </p>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Academic Recovery and Accessible Learning Program
          </h2>
          <p className="max-w-3xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Track diagnostic improvements, weekly remedial sessions, daily attendance, and DepEd-compliant reports
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">Aral Basic: {basicTrackCount}</span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span className="tabular-nums">Aral Plus: {plusTrackCount}</span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateToForm(1)}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
          >
            <BookOpen size={14} />
            Open ARAL Forms
          </button>
        </div>
      </div>

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Identified</span>
            <Users size={15} className="shrink-0 text-slate-400" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
            {stats.identified}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Learners pending</p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Enrolled</span>
            <GraduationCap size={15} className="shrink-0 text-indigo-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-indigo-600 tabular-nums dark:text-indigo-400">
            {stats.enrolled}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Active in program</p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Sessions</span>
            <Calendar size={15} className="shrink-0 text-amber-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
            {stats.activeSessions}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Conducted logs</p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Completed</span>
            <CheckCircle size={15} className="shrink-0 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-emerald-600 tabular-nums dark:text-emerald-400">
            {stats.completed}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Graduated learners</p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Avg Attendance</span>
            <Activity size={15} className="shrink-0 text-indigo-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
            {stats.avgAttendance}%
          </p>
          <p
            className={`mt-0.5 text-[11px] font-medium ${
              stats.avgAttendance >= 85
                ? 'text-emerald-600 dark:text-emerald-400'
                : stats.avgAttendance > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {attendanceLabel}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200/90 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
            <span className="text-xs font-medium">Gain Rate</span>
            <TrendingUp size={15} className="shrink-0 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums dark:text-white">
            +{stats.improvementRate}%
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">Avg score boost</p>
        </div>
      </div>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Pre-Test vs Post-Test */}
        <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Diagnostic Progress (Form 5)
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Pre-test vs post-test performance scores out of 50
              </p>
            </div>
            <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
              Top learners growth
            </span>
          </div>
          <div className="h-64 min-w-0">
            {improvementChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={improvementChartData} margin={{ top: 12, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} domain={[0, 50]} />
                  <Tooltip
                    cursor={{ fill: 'rgba(148, 163, 184, 0.12)' }}
                    contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }}
                  />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 11 }} />
                  <Bar dataKey="Pre-Test" fill="#94a3b8" radius={[4, 4, 0, 0]} barSize={16} />
                  <Bar dataKey="Post-Test" fill="#4f46e5" radius={[4, 4, 0, 0]} barSize={16} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No enrolled learners with diagnostic data yet.
              </div>
            )}
          </div>
        </div>

        {/* Status Distribution */}
        <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Status Breakdown
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Distribution of ARAL learners
            </p>
          </div>
          <div className="relative flex h-44 items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={enrollmentStatusData}
                  cx="50%"
                  cy="50%"
                  innerRadius={52}
                  outerRadius={72}
                  paddingAngle={4}
                  dataKey="value"
                >
                  {enrollmentStatusData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute text-center">
              <span className="text-2xl font-semibold text-slate-900 tabular-nums dark:text-white">
                {learners.length}
              </span>
              <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Total
              </span>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
            {enrollmentStatusData.map((s, idx) => (
              <div key={idx} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                  {s.name}
                </span>
                <strong className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                  {s.value}
                </strong>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Attendance Trend & Notifications */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="flex flex-col rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Attendance Trend Rate
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Weekly progression of registered learner attendance
              </p>
            </div>
            <span className="text-xs font-medium text-emerald-600 tabular-nums dark:text-emerald-400 whitespace-nowrap">
              Target: 85%+
            </span>
          </div>
          <div className="h-60 min-w-0">
            {attendanceTrendData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={attendanceTrendData} margin={{ top: 12, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#64748b' }} domain={[0, 100]} />
                  <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
                  <Line type="monotone" dataKey="Attendance Rate" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3.5 }} activeDot={{ r: 5 }} />
                </LineChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-200 px-4 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No attendance logs entered yet. Open Form 3 to record daily entries.
              </div>
            )}
          </div>
        </div>

        {/* Notifications List */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5 dark:border-slate-800">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <Bell size={15} className="text-amber-500" />
              Notifications
            </h3>
            <span className="text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
              {notifications.length} {notifications.length === 1 ? 'alert' : 'alerts'}
            </span>
          </div>
          <div className="max-h-[264px] flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {notifications.map((n) => (
              <div key={n.id} className="flex items-start gap-3 px-5 py-3.5 text-xs">
                <AlertTriangle
                  size={14}
                  className={`mt-0.5 shrink-0 ${
                    n.severity === 'high'
                      ? 'text-rose-500'
                      : n.severity === 'medium'
                      ? 'text-amber-500'
                      : 'text-indigo-500'
                  }`}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wide ${
                        n.severity === 'high'
                          ? 'text-rose-700 dark:text-rose-400'
                          : n.severity === 'medium'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-indigo-700 dark:text-indigo-400'
                      }`}
                    >
                      {n.type}
                    </span>
                    <button
                      type="button"
                      onClick={() => onDismissNotification(n.id)}
                      className="shrink-0 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                  <p className="leading-relaxed text-slate-600 dark:text-slate-300">{n.message}</p>
                </div>
              </div>
            ))}
            {notifications.length === 0 && (
              <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                No active warnings or missing consents.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Subject Diagnostic Metrics */}
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Subject Competency Boost Rates
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Diagnostic growth results consolidated by core remediation subjects
          </p>
        </div>
        <div className="grid grid-cols-1 divide-y divide-slate-100 dark:divide-slate-800 md:grid-cols-3 md:divide-x md:divide-y-0">
          {subjectPerformanceData.map((sub, idx) => (
            <div key={idx} className="space-y-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-white">
                  {sub.subject}
                </span>
                <span className="text-xs font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">
                  +{sub.Improvement} gain
                </span>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  <span>
                    Pre-Test: <strong className="font-semibold text-slate-800 dark:text-slate-200">{sub.Pre}/50</strong>
                  </span>
                  <span>
                    Post-Test: <strong className="font-semibold text-slate-800 dark:text-slate-200">{sub.Post}/50</strong>
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all"
                    style={{ width: `${Math.min(100, (sub.Post / 50) * 100)}%` }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
