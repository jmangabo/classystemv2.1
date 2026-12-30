import React, { useState, useEffect } from 'react';
import { 
  AralSchoolInfo, 
  AralCompetency, 
  AralRole 
} from './AralData';
import { 
  School, 
  Plus, 
  Edit, 
  Trash2, 
  Save, 
  BookOpen, 
  User, 
  Layers, 
  ListPlus, 
  CheckCircle2 
} from 'lucide-react';
import { db } from '../firebase';
import { collection, query, where, onSnapshot, getDocs } from 'firebase/firestore';

interface AralMasterDataProps {
  schoolInfo: AralSchoolInfo;
  onUpdateSchool: (info: AralSchoolInfo) => void;
  competencies: AralCompetency[];
  onAddCompetency: (comp: AralCompetency) => void;
  onDeleteCompetency: (id: string) => void;
  activeRole: AralRole;
  selectedSection?: any;
  sections?: any[];
  aralClasses?: any[];
  onCreateAralClass?: (gradeLevel: number, name: string, tutorName: string, tutorEmail: string, studentIds: string[], targetSubject?: string) => void;
  onUpdateAralClass?: (classId: string, tutorName: string, tutorEmail: string, studentIds: string[], targetSubject?: string, name?: string, gradeLevel?: number) => void;
  onDeleteAralClass?: (classId: string) => void;
  userProfile?: any;
}

export const AralMasterData: React.FC<AralMasterDataProps> = ({
  schoolInfo,
  onUpdateSchool,
  competencies,
  onAddCompetency,
  onDeleteCompetency,
  activeRole,
  selectedSection = null,
  sections = [],
  aralClasses = [],
  onCreateAralClass,
  onUpdateAralClass,
  onDeleteAralClass,
  userProfile
}) => {
  const [subTab, setSubTab] = useState<'school' | 'competencies' | 'subjects' | 'sections'>('competencies');

  // Edit School Info States
  const [editSchool, setEditSchool] = useState<AralSchoolInfo>({ ...schoolInfo });
  const [isSaved, setIsSaved] = useState(false);
  const [newCoordinatorEmail, setNewCoordinatorEmail] = useState('');

  // Sync editSchool with schoolInfo prop changes
  useEffect(() => {
    if (schoolInfo) {
      setEditSchool({ ...schoolInfo });
    }
  }, [schoolInfo]);

  const handleAddCoordinatorEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCoordinatorEmail.trim()) return;
    
    const email = newCoordinatorEmail.trim().toLowerCase();
    const currentEmails = editSchool.coordinatorEmails || [];
    
    if (currentEmails.includes(email)) {
      alert("This email is already assigned as an ARAL Coordinator.");
      return;
    }
    
    const updatedEmails = [...currentEmails, email];
    const updatedSchool = { ...editSchool, coordinatorEmails: updatedEmails };
    setEditSchool(updatedSchool);
    onUpdateSchool(updatedSchool);
    setNewCoordinatorEmail('');
  };

  const handleRemoveCoordinatorEmail = (emailToRemove: string) => {
    const currentEmails = editSchool.coordinatorEmails || [];
    const updatedEmails = currentEmails.filter(e => e !== emailToRemove);
    const updatedSchool = { ...editSchool, coordinatorEmails: updatedEmails };
    setEditSchool(updatedSchool);
    onUpdateSchool(updatedSchool);
  };

  // Editing tutor states
  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [editingTutorName, setEditingTutorName] = useState<string>('');
  const [editingTutorEmail, setEditingTutorEmail] = useState<string>('');
  const [editingLearnerIdentified, setEditingLearnerIdentified] = useState<number>(0);
  const [editingAralLearnerIds, setEditingAralLearnerIds] = useState<string[]>([]);
  const [sectionStudents, setSectionStudents] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any[]>([]);

  // Add ARAL Class Modal States
  const [isAddClassModalOpen, setIsAddClassModalOpen] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassGradeLevel, setNewClassGradeLevel] = useState<number>(1);
  const [newClassTutorName, setNewClassTutorName] = useState('');
  const [newClassTutorEmail, setNewClassTutorEmail] = useState('');
  const [newClassStudentIds, setNewClassStudentIds] = useState<string[]>([]);
  const [newClassTargetSubject, setNewClassTargetSubject] = useState('Mathematics & Reading');
  const [addClassModalStudents, setAddClassModalStudents] = useState<any[]>([]);

  // Edit ARAL Class Modal States
  const [isEditClassModalOpen, setIsEditClassModalOpen] = useState(false);
  const [editClassId, setEditClassId] = useState('');
  const [editClassName, setEditClassName] = useState('');
  const [editClassGradeLevel, setEditClassGradeLevel] = useState<number>(1);
  const [editClassTutorName, setEditClassTutorName] = useState('');
  const [editClassTutorEmail, setEditClassTutorEmail] = useState('');
  const [editClassStudentIds, setEditClassStudentIds] = useState<string[]>([]);
  const [editClassTargetSubject, setEditClassTargetSubject] = useState('');
  const [editClassModalStudents, setEditClassModalStudents] = useState<any[]>([]);

  // Delete ARAL Class Modal States
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [classToDelete, setClassToDelete] = useState<any | null>(null);

  // Fetch students belonging to the chosen grade level for the new class modal
  useEffect(() => {
    if (!isAddClassModalOpen || !newClassGradeLevel) {
      setAddClassModalStudents([]);
      return;
    }

    const gradeLevelSections = sections.filter(s => {
      // If gradeLevel is missing, we try to include it to be safe
      if (s.gradeLevel === undefined || s.gradeLevel === null) {
        return true;
      }
      const secGradeNum = parseInt(String(s.gradeLevel).replace(/\D/g, ''), 10);
      return secGradeNum === newClassGradeLevel;
    });
    if (gradeLevelSections.length === 0) {
      setAddClassModalStudents([]);
      return;
    }

    const loadStudentsForNewClass = async () => {
      try {
        let allStudents: any[] = [];
        for (const sec of gradeLevelSections) {
          const q = query(collection(db, `sections/${sec.id}/students`));
          const snap = await getDocs(q);
          snap.forEach((doc) => {
            allStudents.push({ id: doc.id, sectionId: sec.id, sectionName: sec.name, ...doc.data() });
          });
        }
        allStudents.sort((a, b) => {
          const nameA = `${a.lastName || ''} ${a.firstName || ''}`.trim().toLowerCase();
          const nameB = `${b.lastName || ''} ${b.firstName || ''}`.trim().toLowerCase();
          return nameA.localeCompare(nameB);
        });
        setAddClassModalStudents(allStudents);
      } catch (err) {
        console.error("Error loading students for new class: ", err);
      }
    };

    loadStudentsForNewClass();
  }, [isAddClassModalOpen, newClassGradeLevel, sections]);

  // Fetch students belonging to the chosen grade level for the edit class modal
  useEffect(() => {
    if (!isEditClassModalOpen || !editClassGradeLevel) {
      setEditClassModalStudents([]);
      return;
    }

    const gradeLevelSections = sections.filter(s => {
      // If gradeLevel is missing, we try to include it to be safe
      if (s.gradeLevel === undefined || s.gradeLevel === null) {
        return true;
      }
      const secGradeNum = parseInt(String(s.gradeLevel).replace(/\D/g, ''), 10);
      return secGradeNum === editClassGradeLevel;
    });
    if (gradeLevelSections.length === 0) {
      setEditClassModalStudents([]);
      return;
    }

    const loadStudentsForEditClass = async () => {
      try {
        let allStudents: any[] = [];
        for (const sec of gradeLevelSections) {
          const q = query(collection(db, `sections/${sec.id}/students`));
          const snap = await getDocs(q);
          snap.forEach((doc) => {
            allStudents.push({ id: doc.id, sectionId: sec.id, sectionName: sec.name, ...doc.data() });
          });
        }
        allStudents.sort((a, b) => {
          const nameA = `${a.lastName || ''} ${a.firstName || ''}`.trim().toLowerCase();
          const nameB = `${b.lastName || ''} ${b.firstName || ''}`.trim().toLowerCase();
          return nameA.localeCompare(nameB);
        });
        setEditClassModalStudents(allStudents);
      } catch (err) {
        console.error("Error loading students for edit class: ", err);
      }
    };

    loadStudentsForEditClass();
  }, [isEditClassModalOpen, editClassGradeLevel, sections]);

  // Fetch school users (teachers and coordinators, excluding students) reactively
  useEffect(() => {
    const sId = schoolInfo?.schoolId || (sections && sections.length > 0 ? sections[0].schoolId : null);
    if (!sId) return;

    const q = query(
      collection(db, "users"),
      where("schoolId", "==", sId)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list: any[] = [];
      snap.forEach((d) => {
        const u = d.data();
        if (u.role !== "student") {
          list.push({ uid: d.id, ...u });
        }
      });
      list.sort((a, b) => (a.displayName || a.email || "").localeCompare(b.displayName || b.email || ""));
      setCandidates(list);
    }, (err) => {
      console.error("Error loading candidates in AralMasterData: ", err);
    });

    return () => unsub();
  }, [schoolInfo?.schoolId, sections]);

  useEffect(() => {
    if (!editingSectionId) {
      setSectionStudents([]);
      return;
    }
    const cls = aralClasses.find(c => c.id === editingSectionId);
    if (!cls) return;

    // Fetch all students for the school and filter by grade level (or fetch via group collection)
    // Actually, since we have the sections array, we can find all section IDs for this grade level.
    const gradeLevelSections = sections.filter(s => {
      if (s.gradeLevel === undefined || s.gradeLevel === null) return false;
      const secGradeNum = parseInt(String(s.gradeLevel).replace(/\D/g, ''), 10);
      const clsGradeNum = parseInt(String(cls.gradeLevel).replace(/\D/g, ''), 10);
      return secGradeNum === clsGradeNum;
    });
    if (gradeLevelSections.length === 0) {
      setSectionStudents([]);
      return;
    }

    const loadStudents = async () => {
      let allStudents: any[] = [];
      for (const sec of gradeLevelSections) {
        const q = query(collection(db, `sections/${sec.id}/students`));
        const snap = await getDocs(q);
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        allStudents = [...allStudents, ...list];
      }
      allStudents.sort((a, b) => {
        const nameA = `${a.lastName || ''} ${a.firstName || ''}`.trim().toLowerCase();
        const nameB = `${b.lastName || ''} ${b.firstName || ''}`.trim().toLowerCase();
        return nameA.localeCompare(nameB);
      });
      setSectionStudents(allStudents);
    };
    loadStudents();
  }, [editingSectionId, aralClasses, sections]);


  const handleSaveTutor = (classId: string) => {
    if (onUpdateAralClass) {
      onUpdateAralClass(classId, editingTutorName, editingTutorEmail, editingAralLearnerIds);
    }
    setEditingSectionId(null);
    setEditingTutorName('');
    setEditingTutorEmail('');
    setEditingLearnerIdentified(0);
    setEditingAralLearnerIds([]);
  };

  const handleSaveNewClass = () => {
    if (!newClassName.trim()) {
      alert("Please provide an ARAL Class Name.");
      return;
    }
    if (onCreateAralClass) {
      onCreateAralClass(
        newClassGradeLevel,
        newClassName.trim(),
        newClassTutorName.trim() || 'Teacher Karen Villena',
        newClassTutorEmail.trim(),
        newClassStudentIds,
        newClassTargetSubject.trim() || 'Mathematics & Reading'
      );
    }
    setIsAddClassModalOpen(false);
  };

  const handleOpenEditModal = (cls: any) => {
    setEditClassId(cls.id);
    setEditClassName(cls.name || '');
    setEditClassGradeLevel(cls.gradeLevel || 1);
    setEditClassTutorName(cls.adviserName || '');
    setEditClassTutorEmail(cls.adviserEmail || '');
    setEditClassStudentIds(cls.studentIds || []);
    setEditClassTargetSubject(cls.targetSubject || 'Mathematics & Reading');
    setIsEditClassModalOpen(true);
  };

  const handleSaveEditClass = () => {
    if (!editClassName.trim()) {
      alert("Please provide an ARAL Class Name.");
      return;
    }
    if (onUpdateAralClass) {
      onUpdateAralClass(
        editClassId,
        editClassTutorName.trim() || 'Teacher Karen Villena',
        editClassTutorEmail.trim(),
        editClassStudentIds,
        editClassTargetSubject.trim() || 'Mathematics & Reading',
        editClassName.trim(),
        editClassGradeLevel
      );
    }
    setIsEditClassModalOpen(false);
  };

  const handleDeleteClass = () => {
    if (!onDeleteAralClass) return;
    if (window.confirm(`Are you sure you want to permanently delete the ARAL Class "${editClassName}"? This action cannot be undone.`)) {
      onDeleteAralClass(editClassId);
      setIsEditClassModalOpen(false);
    }
  };

  // Active Grade Level text normalization (e.g. "Grade 7")
  const activeGradeText = React.useMemo(() => {
    if (!selectedSection || !selectedSection.gradeLevel) return 'Grade 7';
    const gl = String(selectedSection.gradeLevel).trim();
    if (gl.toLowerCase().startsWith('grade')) return gl;
    return `Grade ${gl}`;
  }, [selectedSection]);

  const [showAllGrades, setShowAllGrades] = useState(false);

  // Competency States
  const [newComp, setNewComp] = useState({
    subject: 'Reading',
    gradeLevel: activeGradeText,
    code: '',
    description: '',
    week: 'Week 1',
    lesson: ''
  });

  // Sync newComp grade level when active grade level changes
  React.useEffect(() => {
    if (activeGradeText) {
      setNewComp(prev => ({ ...prev, gradeLevel: activeGradeText }));
    }
  }, [activeGradeText]);

  const handleSchoolSave = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateSchool(editSchool);
    setIsSaved(true);
    setTimeout(() => setIsSaved(false), 3000);
  };

  const handleAddComp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newComp.code || !newComp.description) return;
    onAddCompetency({
      id: `comp-${Date.now()}`,
      ...newComp
    });
    setNewComp(prev => ({ ...prev, code: '', description: '', lesson: '' }));
  };

  // Filter competencies based on active grade level
  const displayedCompetencies = React.useMemo(() => {
    if (showAllGrades || !selectedSection) return competencies;
    return competencies.filter(c => c.gradeLevel.toLowerCase() === activeGradeText.toLowerCase());
  }, [competencies, activeGradeText, showAllGrades, selectedSection]);

  // Filter sections list to show same grade level by default
  const [showAllSections, setShowAllSections] = useState(false);

  const displayedSections = React.useMemo(() => {
    if (!aralClasses || aralClasses.length === 0) return [];
    if (showAllSections || !selectedSection) return aralClasses;
    
    const activeGradeNum = selectedSection.gradeLevel ? parseInt(String(selectedSection.gradeLevel).replace(/\D/g, ''), 10) : 0;
    
    return aralClasses.filter(s => {
      if (s.gradeLevel === undefined || s.gradeLevel === null) return false;
      const secGradeNum = parseInt(String(s.gradeLevel).replace(/\D/g, ''), 10);
      return activeGradeNum === secGradeNum;
    });
  }, [aralClasses, selectedSection, showAllSections]);

  const isEditable = activeRole === 'Admin' || activeRole === 'ARAL Coordinator';

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
      {/* Sub-tab Underline Navigation */}
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200/90 bg-slate-50/60 px-4 dark:border-slate-800 dark:bg-slate-800/30">
        {[
          { id: 'school' as const, label: 'School Information', icon: <School size={14} /> },
          { id: 'competencies' as const, label: 'Learning Competencies', icon: <ListPlus size={14} /> },
          { id: 'subjects' as const, label: 'Subjects & Programs', icon: <BookOpen size={14} /> },
          { id: 'sections' as const, label: 'Remedial Sections & Classes', icon: <Layers size={14} /> }
        ].map(t => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 border-b-2 px-3.5 py-3 text-xs font-semibold transition-colors cursor-pointer ${
              subTab === t.id
                ? 'border-indigo-600 text-indigo-700 dark:border-indigo-400 dark:text-indigo-400'
                : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      <div className="p-5 sm:p-6">
        {/* TAB 1: SCHOOL INFO */}
        {subTab === 'school' && (
          <div className="max-w-2xl space-y-8">
            <div className="space-y-4">
              <div>
                <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900 dark:text-white">
                  <School size={16} className="text-indigo-600 dark:text-indigo-400" />
                  Philippine DepEd School Registry
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Official school identification printed on ARAL reports and forms.
                </p>
              </div>

              <form onSubmit={handleSchoolSave} className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">School ID (6 digits)</label>
                    <input
                      type="text"
                      required
                      disabled={!isEditable}
                      value={editSchool.schoolId}
                      onChange={e => setEditSchool(prev => ({ ...prev, schoolId: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40 dark:disabled:bg-slate-800/50 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">School Year</label>
                    <input
                      type="text"
                      required
                      disabled={!isEditable}
                      value={editSchool.schoolYear}
                      onChange={e => setEditSchool(prev => ({ ...prev, schoolYear: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40 dark:disabled:bg-slate-800/50 tabular-nums"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Official School Name</label>
                  <input
                    type="text"
                    required
                    disabled={!isEditable}
                    value={editSchool.schoolName}
                    onChange={e => setEditSchool(prev => ({ ...prev, schoolName: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40 dark:disabled:bg-slate-800/50"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Region</label>
                    <input
                      type="text"
                      required
                      disabled={!isEditable}
                      value={editSchool.region}
                      onChange={e => setEditSchool(prev => ({ ...prev, region: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40 dark:disabled:bg-slate-800/50"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">Division</label>
                    <input
                      type="text"
                      required
                      disabled={!isEditable}
                      value={editSchool.division}
                      onChange={e => setEditSchool(prev => ({ ...prev, division: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40 dark:disabled:bg-slate-800/50"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">District</label>
                    <input
                      type="text"
                      required
                      disabled={!isEditable}
                      value={editSchool.district}
                      onChange={e => setEditSchool(prev => ({ ...prev, district: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40 dark:disabled:bg-slate-800/50"
                    />
                  </div>
                </div>

                {isEditable && (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="submit"
                      className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                    >
                      <Save size={14} />
                      Save Changes
                    </button>
                    {isSaved && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 size={14} />
                        School settings updated.
                      </span>
                    )}
                  </div>
                )}
              </form>
            </div>

            {/* Designated ARAL Coordinators Section */}
            <div className="border-t border-slate-100 pt-7 dark:border-slate-800">
              <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900 dark:text-white">
                <User size={16} className="text-indigo-600 dark:text-indigo-400" />
                Designated ARAL Coordinators
              </h3>
              <p className="mt-1 mb-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Assign educators who can accomplish reports, edit Master Data Registries, and manage the ARAL Program Module as coordinators.
              </p>

              <div className="mb-4 space-y-2">
                {(!editSchool.coordinatorEmails || editSchool.coordinatorEmails.length === 0) ? (
                  <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/30 dark:text-slate-400">
                    No designated ARAL Coordinators assigned yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {editSchool.coordinatorEmails.map((email) => (
                      <div key={email} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/90 bg-slate-50/50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
                          <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">{email}</span>
                        </div>
                        {(userProfile?.role === 'system_admin' || userProfile?.role === 'admin') && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCoordinatorEmail(email)}
                            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 cursor-pointer"
                            title="Remove assignment"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {(userProfile?.role === 'system_admin' || userProfile?.role === 'admin') ? (
                <form onSubmit={handleAddCoordinatorEmail} className="flex max-w-md flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="email"
                    required
                    placeholder="Enter teacher's email address..."
                    value={newCoordinatorEmail}
                    onChange={e => setNewCoordinatorEmail(e.target.value)}
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:focus:ring-indigo-900/40"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                  >
                    <Plus size={14} />
                    Assign Coordinator
                  </button>
                </form>
              ) : (
                <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/30 dark:text-sky-200">
                  Only System Administrators or School Heads can assign or modify ARAL Coordinators.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: COMPETENCIES */}
        {subTab === 'competencies' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900 dark:text-white">
                  <ListPlus size={16} className="text-indigo-600 dark:text-indigo-400" />
                  Learning Competencies Registry
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Manage diagnostic benchmarks mapped to session logs and progress reports.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAllGrades(prev => !prev)}
                className="self-start whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 sm:self-auto cursor-pointer"
              >
                {showAllGrades ? `Filter to ${activeGradeText}` : 'Show All Grade Levels'}
              </button>
            </div>

            {isEditable && (
              <form onSubmit={handleAddComp} className="space-y-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/30 sm:p-5">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Add New Competency Code
                </p>
                <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-5">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Subject</label>
                    <select
                      value={newComp.subject}
                      onChange={e => setNewComp(prev => ({ ...prev, subject: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="Reading">Reading / English</option>
                      <option value="Mathematics">Mathematics</option>
                      <option value="Science">Science</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Grade Level</label>
                    <select
                      value={newComp.gradeLevel}
                      onChange={e => setNewComp(prev => ({ ...prev, gradeLevel: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {[1,2,3,4,5,6,7,8,9,10].map(g => (
                        <option key={g} value={`Grade ${g}`}>Grade {g}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Remedial Week</label>
                    <select
                      value={newComp.week || 'Week 1'}
                      onChange={e => setNewComp(prev => ({ ...prev, week: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      {Array.from({ length: 12 }, (_, i) => `Week ${i + 1}`).map(w => (
                        <option key={w} value={w}>{w}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Competency Code</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. M7NS-I-b-1"
                      value={newComp.code}
                      onChange={e => setNewComp(prev => ({ ...prev, code: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Lesson / Topic</label>
                    <input
                      type="text"
                      placeholder="e.g. Addition of Decimals"
                      value={newComp.lesson || ''}
                      onChange={e => setNewComp(prev => ({ ...prev, lesson: e.target.value }))}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Competency Description</label>
                  <textarea
                    required
                    rows={2}
                    placeholder="Describe what skills the learner must master..."
                    value={newComp.description}
                    onChange={e => setNewComp(prev => ({ ...prev, description: e.target.value }))}
                    className="w-full resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus size={14} />
                  Add Competency
                </button>
              </form>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400">
              {selectedSection && !showAllGrades ? (
                <>
                  Showing competencies for <strong className="font-semibold text-slate-800 dark:text-slate-200">{activeGradeText}</strong>
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="tabular-nums">{displayedCompetencies.length} registered</span>
                </>
              ) : (
                <>
                  Showing competencies across all grade levels
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="tabular-nums">{displayedCompetencies.length} registered</span>
                </>
              )}
            </p>

            {/* Competencies Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Grade</th>
                    <th className="px-4 py-3">Week</th>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Lesson Topic</th>
                    <th className="px-4 py-3">Description</th>
                    {isEditable && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                  {displayedCompetencies.length > 0 ? (
                    displayedCompetencies.map(comp => (
                      <tr key={comp.id} className="transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`font-semibold ${
                            comp.subject === 'Reading'
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : comp.subject === 'Mathematics'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-teal-600 dark:text-teal-400'
                          }`}>
                            {comp.subject}
                          </span>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600 dark:text-slate-400">{comp.gradeLevel}</td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-400">{comp.week || 'Week 1'}</td>
                        <td className="px-4 py-3 whitespace-nowrap font-mono font-semibold text-slate-900 dark:text-slate-100">{comp.code}</td>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-slate-100">{comp.lesson || '—'}</td>
                        <td className="max-w-sm px-4 py-3 leading-relaxed text-slate-500 dark:text-slate-400">{comp.description}</td>
                        {isEditable && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => onDeleteCompetency(comp.id)}
                              className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 cursor-pointer"
                              title="Delete Competency"
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={isEditable ? 7 : 6} className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                        <div className="flex flex-col items-center justify-center gap-1.5">
                          <ListPlus size={22} className="text-slate-300 dark:text-slate-600" />
                          <p className="font-medium text-slate-700 dark:text-slate-300">No benchmarks registered for {activeGradeText} yet.</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">Add a competency above or click Show All Grade Levels.</p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: SUBJECTS */}
        {subTab === 'subjects' && (
          <div className="space-y-6">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900 dark:text-white">
                <BookOpen size={16} className="text-indigo-600 dark:text-indigo-400" />
                Approved Academic Remediation Core Subjects
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Remediation programs officially mandated under the DepEd ARAL Program framework.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-50/40 p-5 dark:border-slate-800 dark:bg-slate-800/30">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Mandated Core</p>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Reading Program (English & Filipino)</h4>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Focuses on phonics, word mechanics, reading fluency, vocabulary contexts, and structured reading comprehension guides.
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-50/40 p-5 dark:border-slate-800 dark:bg-slate-800/30">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400">Mandated Core</p>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Mathematics Numeracy Program</h4>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Dedicated to fundamental numeracy, fractions, integers arithmetic, and word-problem translation models.
                </p>
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-slate-50/40 p-5 dark:border-slate-800 dark:bg-slate-800/30">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400">Supplemental</p>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Science Remedial Electives</h4>
                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Available for Grades 7 to 10 covering critical scientific methods, systemic models, force mechanics, and life organs.
                </p>
              </div>
            </div>

            <div className="space-y-4 border-t border-slate-100 pt-6 dark:border-slate-800">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">ARAL Program Tracks</h4>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Two recovery tracks tailored to individual learner readiness.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">Track A</p>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Aral Basic</h4>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Designed for learners requiring foundational intervention. Includes basic decoding, syllable-based reading diagnostics, letter sound recognition, and fundamental arithmetic operations.
                  </p>
                </div>
                <div className="space-y-1.5 rounded-xl border border-slate-200/90 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400">Track B</p>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Aral Plus</h4>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Designed for grade-level competency recovery and enrichment. Focuses on reading comprehension, summary mechanics, vocabulary contexts, fractions, word problems, and core Science models.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: SECTIONS */}
        {subTab === 'sections' && (
          <div className="space-y-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight text-slate-900 dark:text-white">
                  <Layers size={16} className="text-indigo-600 dark:text-indigo-400" />
                  Grade Levels & ARAL Classes
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {selectedSection && !showAllSections
                    ? `Showing ARAL classes for ${activeGradeText}`
                    : 'Showing all registered ARAL classes'}
                  <span className="mx-1.5" aria-hidden="true">·</span>
                  <span className="tabular-nums">{displayedSections.length} {displayedSections.length === 1 ? 'class' : 'classes'}</span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {aralClasses && aralClasses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSections(prev => !prev)}
                    className="whitespace-nowrap shrink-0 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {showAllSections ? `Filter to ${activeGradeText}` : 'Show All Grade Levels'}
                  </button>
                )}
                {onCreateAralClass && (
                  <button
                    type="button"
                    onClick={() => {
                      let gradeLevelNum = selectedSection?.gradeLevel ? parseInt(String(selectedSection.gradeLevel).replace(/\D/g, ''), 10) : 0;
                      if (!gradeLevelNum && sections.length > 0) {
                        for (const sec of sections) {
                          if (sec.gradeLevel) {
                            const parsed = parseInt(String(sec.gradeLevel).replace(/\D/g, ''), 10);
                            if (parsed) {
                              gradeLevelNum = parsed;
                              break;
                            }
                          }
                        }
                      }
                      if (!gradeLevelNum) gradeLevelNum = 7;

                      const currentGradeClasses = aralClasses.filter(c => {
                        const classGradeNum = parseInt(String(c.gradeLevel).replace(/\D/g, ''), 10);
                        return classGradeNum === gradeLevelNum;
                      });
                      const nextClassNum = currentGradeClasses.length + 1;
                      setNewClassName(`Class ${nextClassNum}`);
                      setNewClassGradeLevel(gradeLevelNum);
                      setNewClassTutorName('');
                      setNewClassTutorEmail('');
                      setNewClassStudentIds([]);
                      setIsAddClassModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                  >
                    <Plus size={14} />
                    Add ARAL Class
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-slate-800">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200/90 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                    <th className="px-4 py-3">ARAL Class</th>
                    <th className="px-4 py-3">Grade Level</th>
                    <th className="px-4 py-3">Target Subject</th>
                    <th className="px-4 py-3">Active Tutor / Teacher</th>
                    <th className="px-4 py-3 text-right">Learners</th>
                    {isEditable && <th className="px-4 py-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 dark:divide-slate-800 dark:text-slate-300">
                  {displayedSections.length > 0 ? (
                    displayedSections.map(s => {
                      const isCurrentSection = selectedSection && s.name === selectedSection.name;
                      return (
                        <tr
                          key={s.id || s.name}
                          className={`transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/30 ${
                            isCurrentSection ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                          }`}
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            <span className="font-semibold text-slate-900 dark:text-white">{s.name}</span>
                            {isCurrentSection && (
                              <span className="ml-2 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                                · Active section
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap tabular-nums">Grade {s.gradeLevel}</td>
                          <td className="px-4 py-3">{s.targetSubject || 'Mathematics & Reading'}</td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-medium text-slate-900 dark:text-slate-100">{s.adviserName || 'Teacher Karen Villena'}</span>
                              {s.adviserEmail ? (
                                <span className="text-[11px] text-slate-500 dark:text-slate-400">{s.adviserEmail}</span>
                              ) : (
                                <span className="text-[11px] italic text-slate-400">No email registered</span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                            {s.studentIds?.length || 0}
                          </td>
                          {isEditable && (
                            <td className="px-4 py-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEditModal(s)}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                                  title="Edit ARAL Class"
                                >
                                  <Edit size={12} />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setClassToDelete(s);
                                    setIsDeleteModalOpen(true);
                                  }}
                                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                                  title="Delete ARAL Class"
                                >
                                  <Trash2 size={12} />
                                  Delete
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={isEditable ? 6 : 5} className="px-6 py-12 text-center text-slate-500 dark:text-slate-400">
                        No ARAL classes have been created yet. Click <strong className="font-semibold text-slate-800 dark:text-slate-200">Add ARAL Class</strong> above to set up a remediation class.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {isDeleteModalOpen && classToDelete && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Delete ARAL Class</h3>
              <p className="mt-2 mb-6 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                Permanently delete the ARAL Class <strong className="font-semibold text-slate-900 dark:text-white">&ldquo;{classToDelete.name}&rdquo;</strong>? This action cannot be undone.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsDeleteModalOpen(false);
                    setClassToDelete(null);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteAralClass?.(classToDelete.id);
                    setIsDeleteModalOpen(false);
                    setClassToDelete(null);
                  }}
                  className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-700 cursor-pointer"
                >
                  Delete Permanently
                </button>
              </div>
            </div>
          </div>
        )}

        {isAddClassModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
            <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200/90 px-6 py-4 dark:border-slate-800">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                    <ListPlus size={16} className="text-indigo-600 dark:text-indigo-400" />
                    Add ARAL Class
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Configure a remedial tutoring class and assign learners.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsAddClassModalOpen(false)}
                  aria-label="Close modal"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                  <div className="space-y-5 lg:col-span-5">
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">ARAL Class Name</label>
                        <input
                          type="text"
                          required
                          value={newClassName}
                          onChange={e => setNewClassName(e.target.value)}
                          placeholder="e.g. Class 1"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Grade Level</label>
                        <select
                          value={newClassGradeLevel}
                          onChange={e => {
                            const val = parseInt(e.target.value, 10);
                            setNewClassGradeLevel(val);
                            const currentGradeClasses = aralClasses.filter(c => {
                              const classGradeNum = parseInt(String(c.gradeLevel).replace(/\D/g, ''), 10);
                              return classGradeNum === val;
                            });
                            setNewClassName(`Class ${currentGradeClasses.length + 1}`);
                            setNewClassStudentIds([]);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(lvl => (
                            <option key={lvl} value={lvl}>Grade {lvl}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Target Subject</label>
                        <input
                          type="text"
                          required
                          value={newClassTargetSubject}
                          onChange={e => setNewClassTargetSubject(e.target.value)}
                          placeholder="e.g. Mathematics"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">Assigned Remedial Tutor</p>
                      {candidates.length > 0 && (
                        <div className="space-y-2">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Registered Tutor</label>
                          <select
                            value={newClassTutorEmail}
                            onChange={e => {
                              const val = e.target.value;
                              const matched = candidates.find(c => c.email === val);
                              setNewClassTutorEmail(val);
                              setNewClassTutorName(matched ? (matched.displayName || matched.email) : val);
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="">Select Registered Email...</option>
                            {candidates.map(c => (
                              <option key={c.uid} value={c.email}>
                                {c.displayName || c.email} ({c.email})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Tutor Email</label>
                        <input
                          type="email"
                          value={newClassTutorEmail}
                          onChange={e => {
                            const val = e.target.value;
                            setNewClassTutorEmail(val);
                            const matched = candidates.find(c => (c.email || '').toLowerCase() === val.toLowerCase());
                            if (matched) setNewClassTutorName(matched.displayName || matched.email);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          placeholder="tutor@school.edu"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Tutor Name</label>
                        <input
                          type="text"
                          value={newClassTutorName}
                          onChange={e => setNewClassTutorName(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          placeholder="Tutor Name"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5 border-t border-slate-100 pt-5 dark:border-slate-800 lg:col-span-7 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Identify Learners (Grade {newClassGradeLevel})
                      </span>
                      <span className="text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
                        {newClassStudentIds.length} selected
                      </span>
                    </div>
                    <div className="min-h-[300px] rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-800/30">
                      {addClassModalStudents.length > 0 ? (
                        <div className="grid max-h-[360px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                          {addClassModalStudents.map(student => (
                            <label key={student.id} className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-white dark:hover:bg-slate-800">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                checked={newClassStudentIds.includes(student.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setNewClassStudentIds(prev => [...prev, student.id]);
                                  } else {
                                    setNewClassStudentIds(prev => prev.filter(id => id !== student.id));
                                  }
                                }}
                              />
                              <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                                {student.lastName}, {student.firstName}{' '}
                                <span className="font-normal text-slate-400">({student.sectionName || 'N/A'})</span>
                              </span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <div className="flex min-h-[260px] flex-col items-center justify-center p-8 text-center">
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">No registered students found for Grade {newClassGradeLevel}.</span>
                          <span className="mt-1 text-xs text-slate-400">Add advisory sections and students for Grade {newClassGradeLevel} first.</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200/90 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-800/30">
                <button
                  type="button"
                  onClick={() => setIsAddClassModalOpen(false)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveNewClass}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                >
                  <CheckCircle2 size={14} />
                  Create Class
                </button>
              </div>
            </div>
          </div>
        )}

        {isEditClassModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[2px]">
            <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3 border-b border-slate-200/90 px-6 py-4 dark:border-slate-800">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
                    <Edit size={16} className="text-indigo-600 dark:text-indigo-400" />
                    Edit ARAL Class
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Modify the remedial tutoring class configuration.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditClassModalOpen(false)}
                  aria-label="Close modal"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6">
                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
                  <div className="space-y-5 lg:col-span-5">
                    <div className="space-y-3.5">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">ARAL Class Name</label>
                        <input
                          type="text"
                          required
                          value={editClassName}
                          onChange={e => setEditClassName(e.target.value)}
                          placeholder="e.g. Class 1"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Grade Level</label>
                        <select
                          value={editClassGradeLevel}
                          onChange={e => {
                            const val = parseInt(e.target.value, 10);
                            setEditClassGradeLevel(val);
                            setEditClassStudentIds([]);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(lvl => (
                            <option key={lvl} value={lvl}>Grade {lvl}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">Target Subject</label>
                        <input
                          type="text"
                          required
                          value={editClassTargetSubject}
                          onChange={e => setEditClassTargetSubject(e.target.value)}
                          placeholder="e.g. Mathematics"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                      <p className="text-xs font-semibold text-slate-900 dark:text-white">Assigned Remedial Tutor</p>
                      {candidates.length > 0 && (
                        <div className="space-y-2">
                          <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">Registered Tutor</label>
                          <select
                            value={editClassTutorEmail}
                            onChange={e => {
                              const val = e.target.value;
                              const matched = candidates.find(c => c.email === val);
                              setEditClassTutorEmail(val);
                              setEditClassTutorName(matched ? (matched.displayName || matched.email) : val);
                            }}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="">Select Registered Email...</option>
                            {candidates.map(c => (
                              <option key={c.uid} value={c.email}>
                                {c.displayName || c.email} ({c.email})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Tutor Email</label>
                        <input
                          type="email"
                          value={editClassTutorEmail}
                          onChange={e => {
                            const val = e.target.value;
                            setEditClassTutorEmail(val);
                            const matched = candidates.find(c => (c.email || '').toLowerCase() === val.toLowerCase());
                            if (matched) setEditClassTutorName(matched.displayName || matched.email);
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          placeholder="tutor@school.edu"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Tutor Name</label>
                        <input
                          type="text"
                          value={editClassTutorName}
                          onChange={e => setEditClassTutorName(e.target.value)}
                          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          placeholder="Tutor Name"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5 border-t border-slate-100 pt-5 dark:border-slate-800 lg:col-span-7 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Identify Learners (Grade {editClassGradeLevel})
                      </span>
                      <span className="text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
                        {editClassStudentIds.length} selected
                      </span>
                    </div>
                    <div className="min-h-[300px] rounded-lg border border-slate-200 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-800/30">
                      {editClassModalStudents.length > 0 ? (
                        <div className="grid max-h-[360px] grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
                          {editClassModalStudents.map(student => (
                            <label key={student.id} className="flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-white dark:hover:bg-slate-800">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                checked={editClassStudentIds.includes(student.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setEditClassStudentIds(prev => [...prev, student.id]);
                                  } else {
                                    setEditClassStudentIds(prev => prev.filter(id => id !== student.id));
                                  }
                                }}
                              />
                              <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                                {student.lastName}, {student.firstName}{' '}
                                <span className="font-normal text-slate-400">({student.sectionName || 'N/A'})</span>
                              </span>
                            </label>
                          ))}
                        </div>
                      ) : (
                        <div className="flex min-h-[260px] flex-col items-center justify-center p-8 text-center">
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">No registered students found for Grade {editClassGradeLevel}.</span>
                          <span className="mt-1 text-xs text-slate-400">Add advisory sections and students for Grade {editClassGradeLevel} first.</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/90 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-800/30">
                <div>
                  {onDeleteAralClass && (
                    <button
                      type="button"
                      onClick={handleDeleteClass}
                      className="rounded-lg border border-rose-200 bg-white px-4 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-900/60 dark:bg-slate-900 dark:text-rose-400 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      Delete Class
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditClassModalOpen(false)}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveEditClass}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-indigo-700 cursor-pointer"
                  >
                    <CheckCircle2 size={14} />
                    Save Changes
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
