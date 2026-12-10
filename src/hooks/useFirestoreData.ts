/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { useState, useEffect, useRef, useCallback } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../utils/firebaseAuth';
import { useAuth } from '../services/authService';
import {
  waterQualityService,
  surfaceWaterService,
  rainfallService,
  nurseryService,
  nurseryStockOutService,
  reclamationService,
  guaranteeObligationService,
  reclamationAssessmentService,
  wasteB3Service,
  wasteStorageRuleService,
  tpsLocationService,
  documentService,
  environmentalCostService,
  notificationService,
  solidWasteService,
  capaService,
  complianceMatrixService,
  incidentService,
  regulatoryService,
  amdTreatmentService,
  airEmissionService,
  topsoilErosionService,
  biodiversityService,
  iadlRiskService,
  properRkabService,
  standardsService,
  internalThresholdsService,
  properCriteriaService,
  guaranteeTypesService,
  reclamationCriteriaService,
  gwpSetsService,
  permissionMatrixService,
  pertekSloService,
  reportingCalendarService,
  externalSupervisionService,
  domesticWastewaterService,
  ghgFactorService,
  ghgActivityService,
  DEFAULT_GUARANTEE_TYPES,
  DEFAULT_RECLAMATION_CRITERIA,
  DEFAULT_GWP_SETS,
} from '../services/dbService';
import {
  get12MonthsCutoffISO,
  setStandardsCache,
  setThresholdsCache,
} from '../services/db/common';
import { getOfflineCache, setOfflineCache } from '../utils/googleSync';
import {
  WastewaterData,
  NurseryStockOut,
  SurfaceWaterData,
  RainfallData,
  NurseryData,
  ReclamationPlan,
  ReclamationGuarantee,
  GuaranteeTypesMaster,
  GuaranteeObligation,
  ReclamationCriteriaMaster,
  ReclamationAssessment,
  WasteIn,
  WasteOut,
  WasteStorageRule,
  TpsLocation,
  EnvironmentalDocument,
  ComplianceCalendarEvent,
  EnvironmentalCost,
  AlertNotification,
  SolidWasteData,
  CapaData,
  ComplianceMatrixData,
  IncidentData,
  RegulatoryWatchData,
  AmdTreatmentData,
  AirEmissionData,
  TopsoilErosionData,
  BiodiversityData,
  IadlRiskData,
  ProperRkabData,
  EnvironmentalStandard,
  InternalThresholdsConfig,
  ProperCriteriaMaster,
  PertekSloData,
  ReportingCalendarData,
  ExternalSupervisionData,
  DomesticWastewaterData,
  GhgEmissionFactorData,
  GhgActivityData,
  GhgGwpSetsMaster,
  PermissionMatrixMap,
} from '../types';
import { DEFAULT_INTERNAL_THRESHOLDS, DEFAULT_PROPER_CRITERIA } from '../data/regulations';
import { isSuperintendent, effectiveRole, isActiveApproved, setCachedPermissionMatrix } from '../services/permissionService';
import { subscribeFeatureFlags } from '../services/featureFlagService';
import { compareLatestFirst } from '../utils/dateUtils';

export type OlderDataModuleKey =
  | 'wastewater'
  | 'surfacewater'
  | 'rainfall'
  | 'domestic_wastewater'
  | 'air_emission'
  | 'amd_treatment'
  | 'ghg_activities'
  | 'solid_waste'
  | 'waste_b3';

function mergeByIdDesc<T extends { id: string }>(recent: T[], older: T[]): T[] {
  const map = new Map<string, T>();
  for (const r of recent) map.set(r.id, r);
  for (const o of older) {
    if (!map.has(o.id)) map.set(o.id, o);
  }
  return Array.from(map.values()).sort(compareLatestFirst);
}

export function useFirestoreData(activeTab: string) {
  const { user, profile } = useAuth();

  const [wastewaterRecent, setWastewaterRecent] = useState<WastewaterData[]>([]);
  const [wastewaterOlder, setWastewaterOlder] = useState<WastewaterData[]>([]);
  const [surfaceWaterRecent, setSurfaceWaterRecent] = useState<SurfaceWaterData[]>([]);
  const [surfaceWaterOlder, setSurfaceWaterOlder] = useState<SurfaceWaterData[]>([]);
  const [rainfallRecent, setRainfallRecent] = useState<RainfallData[]>([]);
  const [rainfallOlder, setRainfallOlder] = useState<RainfallData[]>([]);

  const [nursery, setNursery] = useState<NurseryData[]>([]);
  const [nurseryStockOut, setNurseryStockOut] = useState<NurseryStockOut[]>([]);
  const [reclamationPlans, setReclamationPlans] = useState<ReclamationPlan[]>([]);
  const [reclamationGuarantees, setReclamationGuarantees] = useState<ReclamationGuarantee[]>([]);
  const [guaranteeTypes, setGuaranteeTypes] = useState<GuaranteeTypesMaster>({ ...DEFAULT_GUARANTEE_TYPES });
  const [guaranteeObligations, setGuaranteeObligations] = useState<GuaranteeObligation[]>([]);
  const [reclamationCriteria, setReclamationCriteria] = useState<ReclamationCriteriaMaster>({
    ...DEFAULT_RECLAMATION_CRITERIA,
  });
  const [reclamationAssessments, setReclamationAssessments] = useState<ReclamationAssessment[]>([]);

  const [wasteIn, setWasteIn] = useState<WasteIn[]>([]);
  const [wasteOut, setWasteOut] = useState<WasteOut[]>([]);
  const [wasteStorageRules, setWasteStorageRules] = useState<WasteStorageRule[]>([]);
  const [tpsLocations, setTpsLocations] = useState<TpsLocation[]>([]);
  const [wasteAllLoaded, setWasteAllLoaded] = useState(false);

  const [documents, setDocuments] = useState<EnvironmentalDocument[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<ComplianceCalendarEvent[]>([]);

  const [environmentalCosts, setEnvironmentalCosts] = useState<EnvironmentalCost[]>([]);
  const [alerts, setAlerts] = useState<AlertNotification[]>([]);
  const [solidWasteRecent, setSolidWasteRecent] = useState<SolidWasteData[]>([]);
  const [solidWasteOlder, setSolidWasteOlder] = useState<SolidWasteData[]>([]);
  const [capaFindings, setCapaFindings] = useState<CapaData[]>([]);
  const [complianceMatrix, setComplianceMatrix] = useState<ComplianceMatrixData[]>([]);
  const [incidents, setIncidents] = useState<IncidentData[]>([]);
  const [regulatory, setRegulatory] = useState<RegulatoryWatchData[]>([]);
  const [amdTreatmentsRecent, setAmdTreatmentsRecent] = useState<AmdTreatmentData[]>([]);
  const [amdTreatmentsOlder, setAmdTreatmentsOlder] = useState<AmdTreatmentData[]>([]);
  const [airEmissionsRecent, setAirEmissionsRecent] = useState<AirEmissionData[]>([]);
  const [airEmissionsOlder, setAirEmissionsOlder] = useState<AirEmissionData[]>([]);
  const [topsoilErosions, setTopsoilErosions] = useState<TopsoilErosionData[]>([]);
  const [biodiversity, setBiodiversity] = useState<BiodiversityData[]>([]);
  const [iadlRisks, setIadlRisks] = useState<IadlRiskData[]>([]);
  const [properRkab, setProperRkab] = useState<ProperRkabData[]>([]);
  const [standards, setStandards] = useState<EnvironmentalStandard[]>([]);
  const [internalThresholds, setInternalThresholds] = useState<InternalThresholdsConfig>({ ...DEFAULT_INTERNAL_THRESHOLDS });
  const [properCriteria, setProperCriteria] = useState<ProperCriteriaMaster>({ ...DEFAULT_PROPER_CRITERIA });
  const [permissionMatrix, setPermissionMatrix] = useState<PermissionMatrixMap | null>(null);

  const [pertekSlo, setPertekSlo] = useState<PertekSloData[]>([]);
  const [reportingCalendar, setReportingCalendar] = useState<ReportingCalendarData[]>([]);
  const [externalSupervisions, setExternalSupervisions] = useState<ExternalSupervisionData[]>([]);
  const [domesticWastewaterRecent, setDomesticWastewaterRecent] = useState<DomesticWastewaterData[]>([]);
  const [domesticWastewaterOlder, setDomesticWastewaterOlder] = useState<DomesticWastewaterData[]>([]);
  const [ghgFactors, setGhgFactors] = useState<GhgEmissionFactorData[]>([]);
  const [ghgActivitiesRecent, setGhgActivitiesRecent] = useState<GhgActivityData[]>([]);
  const [ghgActivitiesOlder, setGhgActivitiesOlder] = useState<GhgActivityData[]>([]);
  const [gwpSets, setGwpSets] = useState<GhgGwpSetsMaster>({ ...DEFAULT_GWP_SETS });

  const [hasMoreOlder, setHasMoreOlder] = useState<Record<OlderDataModuleKey, boolean>>({
    wastewater: true,
    surfacewater: true,
    rainfall: true,
    domestic_wastewater: true,
    air_emission: true,
    amd_treatment: true,
    ghg_activities: true,
    solid_waste: true,
    waste_b3: true,
  });
  const [isLoadingOlder, setIsLoadingOlder] = useState(false);

  // Loading States
  const [isLoadingWastewater, setIsLoadingWastewater] = useState(false);
  const [isLoadingSurfaceWater, setIsLoadingSurfaceWater] = useState(false);
  const [isLoadingRainfall, setIsLoadingRainfall] = useState(false);
  const [isLoadingNursery, setIsLoadingNursery] = useState(false);
  const [isLoadingReclamation, setIsLoadingReclamation] = useState(false);
  const [isLoadingWaste, setIsLoadingWaste] = useState(false);
  const [isLoadingDocuments, setIsLoadingDocuments] = useState(false);
  const [isLoadingCosts, setIsLoadingCosts] = useState(false);
  const [isLoadingAlerts, setIsLoadingAlerts] = useState(false);
  const [isLoadingSolidWaste, setIsLoadingSolidWaste] = useState(false);
  const [isLoadingCapa, setIsLoadingCapa] = useState(false);
  const [isLoadingCompliance, setIsLoadingCompliance] = useState(false);
  const [isLoadingIncidents, setIsLoadingIncidents] = useState(false);
  const [isLoadingRegulatory, setIsLoadingRegulatory] = useState(false);
  const [isLoadingAmd, setIsLoadingAmd] = useState(false);
  const [isLoadingAirEmission, setIsLoadingAirEmission] = useState(false);
  const [isLoadingTopsoil, setIsLoadingTopsoil] = useState(false);
  const [isLoadingBiodiversity, setIsLoadingBiodiversity] = useState(false);
  const [isLoadingIadl, setIsLoadingIadl] = useState(false);
  const [isLoadingProperRkab, setIsLoadingProperRkab] = useState(false);
  const [isLoadingPertekSlo, setIsLoadingPertekSlo] = useState(false);
  const [isLoadingReportingCalendar, setIsLoadingReportingCalendar] = useState(false);
  const [isLoadingSupervisions, setIsLoadingSupervisions] = useState(false);
  const [isLoadingDomesticWastewater, setIsLoadingDomesticWastewater] = useState(false);
  const [isLoadingGhgInventory, setIsLoadingGhgInventory] = useState(false);

  const subscriptionsRef = useRef<Map<string, () => void>>(new Map());
  const confidentialScopeRef = useRef<boolean | null>(null);

  const isReadyApprovedMember = Boolean(user && user.emailVerified && isActiveApproved(profile));

  useEffect(() => {
    if (!isReadyApprovedMember) {
      subscriptionsRef.current.forEach((unsub) => {
        try { unsub(); } catch {}
      });
      subscriptionsRef.current.clear();
      confidentialScopeRef.current = null;

      setWastewaterRecent([]); setWastewaterOlder([]);
      setSurfaceWaterRecent([]); setSurfaceWaterOlder([]);
      setRainfallRecent([]); setRainfallOlder([]);
      setNursery([]); setNurseryStockOut([]);
      setReclamationPlans([]); setReclamationGuarantees([]);
      setGuaranteeTypes({ ...DEFAULT_GUARANTEE_TYPES });
      setGuaranteeObligations([]);
      setReclamationCriteria({ ...DEFAULT_RECLAMATION_CRITERIA });
      setReclamationAssessments([]);
      setWasteIn([]); setWasteOut([]); setWasteStorageRules([]); setTpsLocations([]);
      setWasteAllLoaded(false);
      setDocuments([]); setCalendarEvents([]);
      setEnvironmentalCosts([]); setAlerts([]);
      setSolidWasteRecent([]); setSolidWasteOlder([]);
      setCapaFindings([]); setComplianceMatrix([]); setIncidents([]); setRegulatory([]);
      setAmdTreatmentsRecent([]); setAmdTreatmentsOlder([]);
      setAirEmissionsRecent([]); setAirEmissionsOlder([]);
      setTopsoilErosions([]);
      setBiodiversity([]); setIadlRisks([]); setProperRkab([]);
      setStandards([]);
      setInternalThresholds({ ...DEFAULT_INTERNAL_THRESHOLDS });
      setProperCriteria({ ...DEFAULT_PROPER_CRITERIA });
      setPermissionMatrix(null);
      setCachedPermissionMatrix(null);
      setPertekSlo([]); setReportingCalendar([]); setExternalSupervisions([]);
      setDomesticWastewaterRecent([]); setDomesticWastewaterOlder([]);
      setGhgFactors([]); setGhgActivitiesRecent([]); setGhgActivitiesOlder([]);
      setGwpSets({ ...DEFAULT_GWP_SETS });
    }
  }, [isReadyApprovedMember]);

  useEffect(() => {
    const subs = subscriptionsRef.current;
    return () => {
      subs.forEach((unsub) => {
        try { unsub(); } catch {}
      });
      subs.clear();
    };
  }, []);

  useEffect(() => {
    if (!isReadyApprovedMember || !profile) return;

    const canReadConfidential = isSuperintendent(profile) || effectiveRole(profile) === 'Auditor';
    if (confidentialScopeRef.current !== null && confidentialScopeRef.current !== canReadConfidential) {
      const recUnsub = subscriptionsRef.current.get('reclamation');
      if (recUnsub) {
        try { recUnsub(); } catch {}
        subscriptionsRef.current.delete('reclamation');
      }
      if (!canReadConfidential) {
        const costsUnsub = subscriptionsRef.current.get('costs');
        if (costsUnsub) {
          try { costsUnsub(); } catch {}
          subscriptionsRef.current.delete('costs');
        }
        const properUnsub = subscriptionsRef.current.get('proper_rkab');
        if (properUnsub) {
          try { properUnsub(); } catch {}
          subscriptionsRef.current.delete('proper_rkab');
        }
        setReclamationGuarantees([]);
        setGuaranteeObligations([]);
        setEnvironmentalCosts([]);
        setProperRkab([]);
        setIsLoadingCosts(false);
        setIsLoadingProperRkab(false);
      }
    }
    confidentialScopeRef.current = canReadConfidential;

    const isOverviewTab = activeTab === 'dashboard' || activeTab === 'executive';

    const syncGroup = (key: string, needed: boolean, attach: () => () => void) => {
      const existing = subscriptionsRef.current.get(key);
      if (!needed) {
        if (existing) {
          try { existing(); } catch {}
          subscriptionsRef.current.delete(key);
        }
        return;
      }
      if (!existing) {
        subscriptionsRef.current.set(key, attach());
      }
    };

    const needsMonitoring = !isOverviewTab && ['monitoring', 'standards_master', 'reports', 'evidence'].includes(activeTab);
    const needsReclamation = !isOverviewTab && ['reclamation', 'reclamation_guarantee', 'reports'].includes(activeTab);
    const needsWaste = !isOverviewTab && ['waste', 'reports'].includes(activeTab);
    const needsSolidWaste = !isOverviewTab && ['solid_waste', 'reports'].includes(activeTab);
    const needsDocuments = !isOverviewTab && ['documents', 'reports'].includes(activeTab);
    const needsCosts = !isOverviewTab && canReadConfidential && ['costs', 'reports'].includes(activeTab);
    const needsCapa = !isOverviewTab && ['findings', 'supervision', 'reports'].includes(activeTab);
    const needsCompliance = !isOverviewTab && ['compliance_matrix', 'reports'].includes(activeTab);
    const needsIncidents = !isOverviewTab && ['incidents', 'reports'].includes(activeTab);
    const needsRegulatory = !isOverviewTab && ['regulatory_watch', 'reports'].includes(activeTab);
    const needsAmd = !isOverviewTab && ['amd_treatment', 'monitoring', 'reports'].includes(activeTab);
    const needsAirEmission = !isOverviewTab && ['air_emission', 'reports'].includes(activeTab);
    const needsTopsoil = !isOverviewTab && ['topsoil_erosion', 'reclamation', 'reports'].includes(activeTab);
    const needsBiodiversity = !isOverviewTab && ['biodiversity', 'reports'].includes(activeTab);
    const needsIadl = !isOverviewTab && ['iadl_risk', 'reports'].includes(activeTab);
    const needsProperRkab = !isOverviewTab && canReadConfidential && ['proper_rkab', 'reports'].includes(activeTab);
    const needsStandards = !isOverviewTab && ['monitoring', 'domestic_wastewater', 'standards_master', 'solid_waste', 'reports', 'evidence'].includes(activeTab);
    const needsPertekSlo = !isOverviewTab && ['pertek_slo', 'reports'].includes(activeTab);
    const needsReportingCalendar = !isOverviewTab && ['reporting_calendar', 'reports'].includes(activeTab);
    const needsSupervisions = !isOverviewTab && ['supervision', 'reports'].includes(activeTab);
    const needsDomesticWastewater = !isOverviewTab && ['domestic_wastewater', 'standards_master', 'reports'].includes(activeTab);
    const needsGhgInventory = !isOverviewTab && ['ghg_inventory', 'reports'].includes(activeTab);

    try {
      syncGroup('monitoring', needsMonitoring, () => {
        setIsLoadingWastewater(true);
        setIsLoadingSurfaceWater(true);
        setIsLoadingRainfall(true);
        const u1 = waterQualityService.subscribe((data) => {
          setWastewaterRecent(data); setIsLoadingWastewater(false);
        });
        const u2 = surfaceWaterService.subscribe((data) => {
          setSurfaceWaterRecent(data); setIsLoadingSurfaceWater(false);
        });
        const u3 = rainfallService.subscribe((data) => {
          setRainfallRecent(data); setIsLoadingRainfall(false);
        });
        return () => { u1(); u2(); u3(); };
      });

      syncGroup('reclamation', needsReclamation, () => {
        setIsLoadingNursery(true);
        setIsLoadingReclamation(true);
        const u1 = nurseryStockOutService.subscribe((data) => {
          setNurseryStockOut(data);
        });
        const u2 = nurseryService.subscribe((data) => {
          setNursery(data); setIsLoadingNursery(false);
        });
        let plansLoaded = false, guaranteesLoaded = !canReadConfidential;
        const u3 = reclamationService.subscribeAll(
          (plans) => {
            setReclamationPlans(plans); plansLoaded = true;
            if (plansLoaded && guaranteesLoaded) setIsLoadingReclamation(false);
          },
          (guarantees) => {
            setReclamationGuarantees(guarantees); guaranteesLoaded = true;
            if (plansLoaded && guaranteesLoaded) setIsLoadingReclamation(false);
          },
          { includeGuarantees: canReadConfidential }
        );
        const u4 = guaranteeTypesService.subscribe((gt) => setGuaranteeTypes(gt));
        const u5 = canReadConfidential ? guaranteeObligationService.subscribe((ob) => setGuaranteeObligations(ob)) : () => {};
        const u6 = reclamationCriteriaService.subscribe((rc) => setReclamationCriteria(rc));
        const u7 = reclamationAssessmentService.subscribe((ra) => setReclamationAssessments(ra));
        return () => { u1(); u2(); u3(); u4(); u5(); u6(); u7(); };
      });

      syncGroup('waste', needsWaste, () => {
        setIsLoadingWaste(true);
        let inLoaded = false, outLoaded = false;
        const u = wasteB3Service.subscribeAll(
          (win) => {
            setWasteIn(win); inLoaded = true;
            if (inLoaded && outLoaded) setIsLoadingWaste(false);
          },
          (wout) => {
            setWasteOut(wout); outLoaded = true;
            if (inLoaded && outLoaded) setIsLoadingWaste(false);
          },
          { loadAll: wasteAllLoaded }
        );
        const uRules = wasteStorageRuleService.subscribe((rules) => setWasteStorageRules(rules));
        const uTps = tpsLocationService.subscribe((tps) => setTpsLocations(tps));
        return () => { u(); uRules(); uTps(); };
      });

      syncGroup('documents', needsDocuments, () => {
        setIsLoadingDocuments(true);
        let docsLoaded = false, eventsLoaded = false;
        return documentService.subscribeAll(
          (docs) => {
            setDocuments(docs); docsLoaded = true;
            if (docsLoaded && eventsLoaded) setIsLoadingDocuments(false);
          },
          (events) => {
            setCalendarEvents(events); eventsLoaded = true;
            if (docsLoaded && eventsLoaded) setIsLoadingDocuments(false);
          }
        );
      });

      syncGroup('costs', needsCosts, () => {
        setIsLoadingCosts(true);
        return environmentalCostService.subscribe((data) => {
          setEnvironmentalCosts(data); setIsLoadingCosts(false);
        });
      });

      syncGroup('solid_waste', needsSolidWaste, () => {
        setIsLoadingSolidWaste(true);
        return solidWasteService.subscribe((data) => {
          setSolidWasteRecent(data); setIsLoadingSolidWaste(false);
        });
      });

      syncGroup('capa', needsCapa, () => {
        setIsLoadingCapa(true);
        return capaService.subscribe((data) => {
          setCapaFindings(data); setIsLoadingCapa(false);
        });
      });

      syncGroup('compliance', needsCompliance, () => {
        setIsLoadingCompliance(true);
        return complianceMatrixService.subscribe((data) => {
          setComplianceMatrix(data); setIsLoadingCompliance(false);
        });
      });

      syncGroup('incidents', needsIncidents, () => {
        setIsLoadingIncidents(true);
        return incidentService.subscribe((data) => {
          setIncidents(data); setIsLoadingIncidents(false);
        });
      });

      syncGroup('regulatory', needsRegulatory, () => {
        setIsLoadingRegulatory(true);
        return regulatoryService.subscribe((data) => {
          setRegulatory(data); setIsLoadingRegulatory(false);
        });
      });

      syncGroup('amd_treatment', needsAmd, () => {
        setIsLoadingAmd(true);
        return amdTreatmentService.subscribe((data) => {
          setAmdTreatmentsRecent(data); setIsLoadingAmd(false);
        });
      });

      syncGroup('air_emission', needsAirEmission, () => {
        setIsLoadingAirEmission(true);
        return airEmissionService.subscribe((data) => {
          setAirEmissionsRecent(data); setIsLoadingAirEmission(false);
        });
      });

      syncGroup('topsoil_erosion', needsTopsoil, () => {
        setIsLoadingTopsoil(true);
        return topsoilErosionService.subscribe((data) => {
          setTopsoilErosions(data); setIsLoadingTopsoil(false);
        });
      });

      syncGroup('biodiversity', needsBiodiversity, () => {
        setIsLoadingBiodiversity(true);
        return biodiversityService.subscribe((data) => {
          setBiodiversity(data); setIsLoadingBiodiversity(false);
        });
      });

      syncGroup('iadl_risk', needsIadl, () => {
        setIsLoadingIadl(true);
        return iadlRiskService.subscribe((data) => {
          setIadlRisks(data); setIsLoadingIadl(false);
        });
      });

      syncGroup('proper_rkab', needsProperRkab, () => {
        setIsLoadingProperRkab(true);
        const u1 = properRkabService.subscribe((data) => {
          setProperRkab(data); setIsLoadingProperRkab(false);
        });
        const u2 = properCriteriaService.subscribe((master) => {
          setProperCriteria(master);
        });
        return () => { u1(); u2(); };
      });

      syncGroup('standards', needsStandards, () => {
        const u1 = standardsService.subscribe((data) => {
          setStandards(data);
        });
        const u2 = internalThresholdsService.subscribe((cfg) => {
          setInternalThresholds(cfg);
        });
        return () => { u1(); u2(); };
      });

      syncGroup('pertek_slo', needsPertekSlo, () => {
        setIsLoadingPertekSlo(true);
        return pertekSloService.subscribe((data) => {
          setPertekSlo(data); setIsLoadingPertekSlo(false);
        });
      });

      syncGroup('reporting_calendar', needsReportingCalendar, () => {
        setIsLoadingReportingCalendar(true);
        return reportingCalendarService.subscribe((data) => {
          setReportingCalendar(data); setIsLoadingReportingCalendar(false);
        });
      });

      syncGroup('external_supervisions', needsSupervisions, () => {
        setIsLoadingSupervisions(true);
        return externalSupervisionService.subscribe((data) => {
          setExternalSupervisions(data); setIsLoadingSupervisions(false);
        });
      });

      syncGroup('domestic_wastewater', needsDomesticWastewater, () => {
        setIsLoadingDomesticWastewater(true);
        return domesticWastewaterService.subscribe((data) => {
          setDomesticWastewaterRecent(data); setIsLoadingDomesticWastewater(false);
        });
      });

      syncGroup('ghg_inventory', needsGhgInventory, () => {
        setIsLoadingGhgInventory(true);
        let fLoaded = false, aLoaded = false;
        const u1 = ghgFactorService.subscribe((data) => {
          setGhgFactors(data); fLoaded = true;
          if (fLoaded && aLoaded) setIsLoadingGhgInventory(false);
        });
        const u2 = ghgActivityService.subscribe((data) => {
          setGhgActivitiesRecent(data); aLoaded = true;
          if (fLoaded && aLoaded) setIsLoadingGhgInventory(false);
        });
        const u3 = gwpSetsService.subscribe((master) => setGwpSets(master));
        return () => { u1(); u2(); u3(); };
      });
    } catch (error) {
      console.error('Gagal mendaftarkan Firestore listeners di hook:', error);
    }

    // One-time lightweight getDocs summaries for Dashboard & Executive views (avoids ~25 open onSnapshot streams)
    if (!isOverviewTab) return;

    let cancelled = false;
    const cutoff = get12MonthsCutoffISO();

    const loadDashboardSummary = async () => {
      const cachedWw = getOfflineCache<WastewaterData[]>('wastewater', []);
      if (cachedWw.length > 0) setWastewaterRecent(cachedWw);
      const cachedSw = getOfflineCache<SurfaceWaterData[]>('surfacewater', []);
      if (cachedSw.length > 0) setSurfaceWaterRecent(cachedSw);
      const cachedRf = getOfflineCache<RainfallData[]>('rainfall', []);
      if (cachedRf.length > 0) setRainfallRecent(cachedRf);
      const cachedNs = getOfflineCache<NurseryData[]>('nursery', []);
      if (cachedNs.length > 0) setNursery(cachedNs);
      const cachedNso = getOfflineCache<NurseryStockOut[]>('nursery_stock_out', []);
      if (cachedNso.length > 0) setNurseryStockOut(cachedNso);
      if (canReadConfidential) {
        const cachedRg = getOfflineCache<ReclamationGuarantee[]>('reclamation_guarantees', []);
        if (cachedRg.length > 0) setReclamationGuarantees(cachedRg);
        const cachedCosts = getOfflineCache<EnvironmentalCost[]>('costs', []);
        if (cachedCosts.length > 0) setEnvironmentalCosts(cachedCosts);
      }
      const cachedWin = getOfflineCache<WasteIn[]>('waste_in', []);
      if (cachedWin.length > 0) setWasteIn(cachedWin);
      const cachedWout = getOfflineCache<WasteOut[]>('waste_out', []);
      if (cachedWout.length > 0) setWasteOut(cachedWout);
      const cachedRules = getOfflineCache<WasteStorageRule[]>('waste_storage_rules', []);
      if (cachedRules.length > 0) setWasteStorageRules(cachedRules);
      const cachedSolid = getOfflineCache<SolidWasteData[]>('solid_waste', []);
      if (cachedSolid.length > 0) setSolidWasteRecent(cachedSolid);
      const cachedDocs = getOfflineCache<EnvironmentalDocument[]>('documents', []);
      if (cachedDocs.length > 0) setDocuments(cachedDocs);
      const cachedEvents = getOfflineCache<ComplianceCalendarEvent[]>('compliance_events', []);
      if (cachedEvents.length > 0) setCalendarEvents(cachedEvents);
      const cachedStds = getOfflineCache<EnvironmentalStandard[]>('standards', []);
      if (cachedStds.length > 0) {
        setStandardsCache(cachedStds, false);
        setStandards(cachedStds);
      }
      const cachedThresholds = getOfflineCache<InternalThresholdsConfig>('env_thresholds', {
        ...DEFAULT_INTERNAL_THRESHOLDS,
      });
      setThresholdsCache(cachedThresholds);
      setInternalThresholds(cachedThresholds);

      await Promise.allSettled([
        getDocs(query(collection(db, 'wastewater'), where('date', '>=', cutoff), orderBy('date', 'desc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as WastewaterData);
          setOfflineCache('wastewater', items);
          setWastewaterRecent(items);
        }),
        getDocs(query(collection(db, 'surfacewater'), where('date', '>=', cutoff), orderBy('date', 'desc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as SurfaceWaterData);
          setOfflineCache('surfacewater', items);
          setSurfaceWaterRecent(items);
        }),
        getDocs(query(collection(db, 'rainfall'), where('date', '>=', cutoff), orderBy('date', 'desc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as RainfallData);
          setOfflineCache('rainfall', items);
          setRainfallRecent(items);
        }),
        getDocs(query(collection(db, 'nursery'), orderBy('dateIn', 'desc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as NurseryData);
          setOfflineCache('nursery', items);
          setNursery(items);
        }),
        getDocs(query(collection(db, 'nursery_stock_out'), orderBy('tanggal', 'desc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as NurseryStockOut);
          setOfflineCache('nursery_stock_out', items);
          setNurseryStockOut(items);
        }),
        ...(canReadConfidential
          ? [
              getDocs(query(collection(db, 'reclamation'), where('id', '>=', 'RG-'), where('id', '<', 'RG.'))).then((snap) => {
                if (cancelled) return;
                const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as ReclamationGuarantee);
                setOfflineCache('reclamation_guarantees', items);
                setReclamationGuarantees(items);
              }),
              getDocs(query(collection(db, 'costs'), orderBy('year', 'desc'))).then((snap) => {
                if (cancelled) return;
                const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalCost);
                setOfflineCache('costs', items);
                setEnvironmentalCosts(items);
              }),
            ]
          : []),
        getDocs(
          wasteAllLoaded
            ? collection(db, 'waste_b3')
            : query(collection(db, 'waste_b3'), where('dateIn', '>=', cutoff), orderBy('dateIn', 'desc'))
        ).then((snap) => {
          if (cancelled) return;
          const items = snap.docs
            .filter((d) => d.id.startsWith('WI-'))
            .map((d) => ({ ...d.data(), id: d.id }) as WasteIn);
          setOfflineCache('waste_in', items);
          setWasteIn(items);
        }),
        getDocs(
          wasteAllLoaded
            ? collection(db, 'waste_b3')
            : query(collection(db, 'waste_b3'), where('dateOut', '>=', cutoff), orderBy('dateOut', 'desc'))
        ).then((snap) => {
          if (cancelled) return;
          const items = snap.docs
            .filter((d) => d.id.startsWith('WO-'))
            .map((d) => ({ ...d.data(), id: d.id }) as WasteOut);
          setOfflineCache('waste_out', items);
          setWasteOut(items);
        }),
        getDocs(query(collection(db, 'waste_storage_rules'), orderBy('wasteCode', 'asc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as WasteStorageRule);
          setOfflineCache('waste_storage_rules', items);
          setWasteStorageRules(items);
        }),
        getDocs(query(collection(db, 'solid_waste'), where('date', '>=', cutoff), orderBy('date', 'desc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as SolidWasteData);
          setOfflineCache('solid_waste', items);
          setSolidWasteRecent(items);
        }),
        getDocs(collection(db, 'documents')).then((snap) => {
          if (cancelled) return;
          const docs = snap.docs
            .filter((d) => d.id.startsWith('DOC-'))
            .map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalDocument);
          const events = snap.docs
            .filter((d) => d.id.startsWith('EV-'))
            .map((d) => ({ ...d.data(), id: d.id }) as ComplianceCalendarEvent);
          setOfflineCache('documents', docs);
          setOfflineCache('compliance_events', events);
          setDocuments(docs);
          setCalendarEvents(events);
        }),
        getDocs(query(collection(db, 'standards'), orderBy('media', 'asc'))).then((snap) => {
          if (cancelled) return;
          const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalStandard);
          setStandardsCache(items, true);
          setStandards(items);
        }),
        getDoc(doc(db, 'app_meta', 'env_thresholds')).then((snap) => {
          if (cancelled || !snap.exists()) return;
          const merged = { ...DEFAULT_INTERNAL_THRESHOLDS, ...(snap.data() as Partial<InternalThresholdsConfig>) };
          setThresholdsCache(merged);
          setInternalThresholds(merged);
        }),
      ]);
    };

    const loadExecutiveSummary = async () => {
      const cachedCapa = getOfflineCache<CapaData[]>('capa', []);
      if (cachedCapa.length > 0) setCapaFindings(cachedCapa);
      const cachedMatrix = getOfflineCache<ComplianceMatrixData[]>('compliance_matrix', []);
      if (cachedMatrix.length > 0) setComplianceMatrix(cachedMatrix);
      const cachedDocs = getOfflineCache<EnvironmentalDocument[]>('documents', []);
      if (cachedDocs.length > 0) setDocuments(cachedDocs);
      const cachedIncidents = getOfflineCache<IncidentData[]>('incidents', []);
      if (cachedIncidents.length > 0) setIncidents(cachedIncidents);
      if (canReadConfidential) {
        const cachedRg = getOfflineCache<ReclamationGuarantee[]>('reclamation_guarantees', []);
        if (cachedRg.length > 0) setReclamationGuarantees(cachedRg);
      }

      setIsLoadingCapa(cachedCapa.length === 0);
      setIsLoadingCompliance(cachedMatrix.length === 0);
      setIsLoadingDocuments(cachedDocs.length === 0);
      setIsLoadingIncidents(cachedIncidents.length === 0);
      if (canReadConfidential) setIsLoadingReclamation(false);

      try {
        await Promise.allSettled([
          getDocs(query(collection(db, 'capa'), orderBy('createdAt', 'desc'))).then((snap) => {
            if (cancelled) return;
            const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as CapaData);
            setOfflineCache('capa', items);
            setCapaFindings(items);
          }),
          getDocs(query(collection(db, 'compliance_matrix'), orderBy('period', 'desc'))).then((snap) => {
            if (cancelled) return;
            const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as ComplianceMatrixData);
            setOfflineCache('compliance_matrix', items);
            setComplianceMatrix(items);
          }),
          getDocs(collection(db, 'documents')).then((snap) => {
            if (cancelled) return;
            const docs = snap.docs
              .filter((d) => d.id.startsWith('DOC-'))
              .map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalDocument);
            const events = snap.docs
              .filter((d) => d.id.startsWith('EV-'))
              .map((d) => ({ ...d.data(), id: d.id }) as ComplianceCalendarEvent);
            setOfflineCache('documents', docs);
            setOfflineCache('compliance_events', events);
            setDocuments(docs);
            setCalendarEvents(events);
          }),
          ...(canReadConfidential
            ? [
                getDocs(query(collection(db, 'reclamation'), where('id', '>=', 'RG-'), where('id', '<', 'RG.'))).then((snap) => {
                  if (cancelled) return;
                  const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as ReclamationGuarantee);
                  setOfflineCache('reclamation_guarantees', items);
                  setReclamationGuarantees(items);
                }),
              ]
            : []),
          getDocs(query(collection(db, 'incidents'), orderBy('date', 'desc'))).then((snap) => {
            if (cancelled) return;
            const items = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as IncidentData);
            setOfflineCache('incidents', items);
            setIncidents(items);
          }),
        ]);
      } finally {
        if (!cancelled) {
          setIsLoadingCapa(false);
          setIsLoadingCompliance(false);
          setIsLoadingDocuments(false);
          setIsLoadingIncidents(false);
          setIsLoadingReclamation(false);
        }
      }
    };

    if (activeTab === 'dashboard') {
      void loadDashboardSummary();
    } else if (activeTab === 'executive') {
      void loadExecutiveSummary();
    }

    return () => {
      cancelled = true;
    };
  }, [isReadyApprovedMember, profile, activeTab, wasteAllLoaded]);

  useEffect(() => {
    if (!isReadyApprovedMember) return;
    setIsLoadingAlerts(true);
    const unsubscribeAlerts = notificationService.subscribe((data) => {
      setAlerts(data);
      setIsLoadingAlerts(false);
    });
    const unsubscribeFlags = subscribeFeatureFlags();
    const unsubscribePermMatrix = permissionMatrixService.subscribe((matrix) => {
      setCachedPermissionMatrix(matrix);
      setPermissionMatrix(matrix);
    });
    return () => {
      unsubscribeAlerts();
      unsubscribeFlags();
      unsubscribePermMatrix();
    };
  }, [isReadyApprovedMember]);

  const wastewater = mergeByIdDesc(wastewaterRecent, wastewaterOlder);
  const surfaceWater = mergeByIdDesc(surfaceWaterRecent, surfaceWaterOlder);
  const rainfall = mergeByIdDesc(rainfallRecent, rainfallOlder);
  const domesticWastewater = mergeByIdDesc(domesticWastewaterRecent, domesticWastewaterOlder);
  const airEmissions = mergeByIdDesc(airEmissionsRecent, airEmissionsOlder);
  const amdTreatments = mergeByIdDesc(amdTreatmentsRecent, amdTreatmentsOlder);
  const ghgActivities = mergeByIdDesc(ghgActivitiesRecent, ghgActivitiesOlder);
  const solidWaste = mergeByIdDesc(solidWasteRecent, solidWasteOlder);

  const loadOlderData = useCallback(async (moduleKey: OlderDataModuleKey) => {
    setIsLoadingOlder(true);
    try {
      if (moduleKey === 'waste_b3') {
        const full = await wasteB3Service.fetchAllHistory();
        setWasteIn(full.wasteIn);
        setWasteOut(full.wasteOut);
        setWasteAllLoaded(true);
        setHasMoreOlder((prev) => ({ ...prev, waste_b3: false }));
        return;
      }

      const oldestOf = (arr: Array<{ date?: string }>) => {
        const dates = arr.map((x) => x.date).filter((d): d is string => Boolean(d)).sort();
        return dates[0] || new Date().toISOString().slice(0, 10);
      };

      if (moduleKey === 'wastewater') {
        const res = await waterQualityService.fetchOlder(oldestOf(wastewater));
        setWastewaterOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, wastewater: res.hasMore }));
      } else if (moduleKey === 'surfacewater') {
        const res = await surfaceWaterService.fetchOlder(oldestOf(surfaceWater));
        setSurfaceWaterOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, surfacewater: res.hasMore }));
      } else if (moduleKey === 'rainfall') {
        const res = await rainfallService.fetchOlder(oldestOf(rainfall));
        setRainfallOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, rainfall: res.hasMore }));
      } else if (moduleKey === 'domestic_wastewater') {
        const res = await domesticWastewaterService.fetchOlder(oldestOf(domesticWastewater));
        setDomesticWastewaterOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, domestic_wastewater: res.hasMore }));
      } else if (moduleKey === 'air_emission') {
        const res = await airEmissionService.fetchOlder(oldestOf(airEmissions));
        setAirEmissionsOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, air_emission: res.hasMore }));
      } else if (moduleKey === 'amd_treatment') {
        const res = await amdTreatmentService.fetchOlder(oldestOf(amdTreatments));
        setAmdTreatmentsOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, amd_treatment: res.hasMore }));
      } else if (moduleKey === 'ghg_activities') {
        const res = await ghgActivityService.fetchOlder(oldestOf(ghgActivities));
        setGhgActivitiesOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, ghg_activities: res.hasMore }));
      } else if (moduleKey === 'solid_waste') {
        const res = await solidWasteService.fetchOlder(oldestOf(solidWaste));
        setSolidWasteOlder((prev) => mergeByIdDesc(prev, res.items));
        setHasMoreOlder((prev) => ({ ...prev, solid_waste: res.hasMore }));
      }
    } finally {
      setIsLoadingOlder(false);
    }
  }, [wastewater, surfaceWater, rainfall, domesticWastewater, airEmissions, amdTreatments, ghgActivities, solidWaste]);

  return {
    wastewater, surfaceWater, rainfall, nursery, nurseryStockOut,
    reclamationPlans, reclamationGuarantees,
    guaranteeTypes, guaranteeObligations, reclamationCriteria, reclamationAssessments,
    wasteIn, wasteOut, wasteStorageRules, tpsLocations,
    documents, calendarEvents,
    environmentalCosts, alerts, solidWaste, capaFindings, complianceMatrix, incidents, regulatory,
    amdTreatments, airEmissions, topsoilErosions, biodiversity, iadlRisks, properRkab,
    standards, internalThresholds, properCriteria, permissionMatrix,
    pertekSlo, reportingCalendar, externalSupervisions, domesticWastewater, ghgFactors, ghgActivities, gwpSets,
    hasMoreOlder, isLoadingOlder, loadOlderData,
    isLoadingWastewater, isLoadingSurfaceWater, isLoadingRainfall,
    isLoadingNursery, isLoadingReclamation, isLoadingWaste,
    isLoadingDocuments, isLoadingCosts, isLoadingAlerts, isLoadingSolidWaste, isLoadingCapa, isLoadingCompliance, isLoadingIncidents, isLoadingRegulatory,
    isLoadingAmd, isLoadingAirEmission, isLoadingTopsoil, isLoadingBiodiversity, isLoadingIadl, isLoadingProperRkab,
    isLoadingPertekSlo, isLoadingReportingCalendar, isLoadingSupervisions, isLoadingDomesticWastewater, isLoadingGhgInventory,
  };
}
