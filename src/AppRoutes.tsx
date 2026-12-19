/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { lazy, Suspense } from 'react';
import { ShieldAlert } from 'lucide-react';
import TableSkeleton from './components/TableSkeleton';
import ModuleErrorBoundary from './components/ModuleErrorBoundary';
import { canAccessModule, canDelete, isSuperintendent } from './services/permissionService';
import { canPerform } from './services/actionPolicy';
import type { UserProfile, WasteStock, WasteLedgerResult } from './types';
import type { useFirestoreData } from './hooks/useFirestoreData';
import type { CrudHandlers } from './hooks/useCrudHandlers';

const DashboardView = lazy(() => import('./components/DashboardView'));
const EnvironmentalCostsView = lazy(() => import('./components/EnvironmentalCostsView'));
const NotificationsView = lazy(() => import('./components/NotificationsView'));
const SolidWasteView = lazy(() => import('./components/SolidWasteView'));
const ExecutiveDashboardView = lazy(() => import('./components/ExecutiveDashboardView'));
const MonitoringView = lazy(() => import('./components/MonitoringView'));
const ReclamationView = lazy(() => import('./components/ReclamationView'));
const WasteB3View = lazy(() => import('./components/WasteB3View'));
const ReportsView = lazy(() => import('./components/ReportsView'));
const AdminManagementView = lazy(() => import('./components/AdminManagementView'));
const EvidenceHub = lazy(() => import('./components/evidence/EvidenceHub'));
const DocumentsView = lazy(() => import('./components/DocumentsView'));
const ComplianceMatrixView = lazy(() => import('./components/ComplianceMatrixView'));
const CapaView = lazy(() => import('./components/CapaView'));
const IncidentView = lazy(() => import('./components/IncidentView'));
const RegulatoryWatchView = lazy(() => import('./components/RegulatoryWatchView'));
const AmdTreatmentView = lazy(() => import('./components/AmdTreatmentView'));
const AirEmissionView = lazy(() => import('./components/AirEmissionView'));
const TopsoilErosionView = lazy(() => import('./components/TopsoilErosionView'));
const BiodiversityView = lazy(() => import('./components/BiodiversityView'));
const IadlRiskView = lazy(() => import('./components/IadlRiskView'));
const ProperRkabView = lazy(() => import('./components/ProperRkabView'));
const PertekSloView = lazy(() => import('./components/PertekSloView'));
const ReportingCalendarView = lazy(() => import('./components/ReportingCalendarView'));
const ExternalSupervisionView = lazy(() => import('./components/ExternalSupervisionView'));
const DomesticWastewaterView = lazy(() => import('./components/DomesticWastewaterView'));
const GhgInventoryView = lazy(() => import('./components/GhgInventoryView'));
const ReclamationGuaranteeView = lazy(() => import('./components/ReclamationGuaranteeView'));
const StandardsMasterView = lazy(() => import('./components/StandardsMasterView'));

interface AppRoutesProps {
  activeTab: string;
  profile: UserProfile | null;
  hasWriteAuthority: boolean;
  data: ReturnType<typeof useFirestoreData>;
  wasteStocks: WasteStock[];
  wasteLedger: WasteLedgerResult;
  handlers: CrudHandlers;
  setTabAndHash: (tab: string) => void;
  showAuthorityWarning: (actionDesc: string) => void;
  regulatorySearchSeed: string;
  onClearRegulatorySearch: () => void;
}

function AccessDeniedPanel({ message }: { message: string }) {
  return (
    <div className="glass-panel border-neon-red/40 rounded-2xl p-8 text-center max-w-xl mx-auto my-12 space-y-4">
      <div className="w-12 h-12 badge-exceeded rounded-full flex items-center justify-center mx-auto">
        <ShieldAlert className="w-6 h-6" />
      </div>
      <h3 className="text-lg font-bold text-text-hi font-heading">Akses Ditolak</h3>
      <p className="text-sm text-text-mid leading-relaxed">{message}</p>
    </div>
  );
}

function ModuleLoadingPanel({ label, columns, rows }: { label: string; columns: number; rows: number }) {
  return (
    <div className="glass-panel rounded-2xl p-6">
      <h3 className="text-xs font-semibold font-mono tracking-widest text-neon-cyan uppercase mb-4">
        {label}
      </h3>
      <TableSkeleton columns={columns} rows={rows} />
    </div>
  );
}

export default function AppRoutes({
  activeTab,
  profile,
  hasWriteAuthority,
  data,
  wasteStocks,
  wasteLedger,
  handlers,
  setTabAndHash,
  showAuthorityWarning,
  regulatorySearchSeed,
  onClearRegulatorySearch,
}: AppRoutesProps) {
  const {
    wastewater,
    surfaceWater,
    rainfall,
    nursery,
    nurseryStockOut,
    reclamationPlans,
    reclamationGuarantees,
    guaranteeTypes,
    guaranteeObligations,
    reclamationCriteria,
    reclamationAssessments,
    wasteIn,
    wasteOut,
    wasteStorageRules,
    tpsLocations,
    documents,
    calendarEvents,
    environmentalCosts,
    alerts,
    solidWaste,
    capaFindings,
    complianceMatrix,
    incidents,
    regulatory,
    amdTreatments,
    airEmissions,
    topsoilErosions,
    biodiversity,
    iadlRisks,
    properRkab,
    standards,
    internalThresholds,
    properCriteria,
    permissionMatrix,
    pertekSlo,
    reportingCalendar,
    externalSupervisions,
    domesticWastewater,
    ghgFactors,
    ghgActivities,
    gwpSets,
    hasMoreOlder,
    isLoadingOlder,
    loadOlderData,
    isLoadingWastewater,
    isLoadingSurfaceWater,
    isLoadingRainfall,
    isLoadingNursery,
    isLoadingReclamation,
    isLoadingWaste,
    isLoadingDocuments,
    isLoadingCosts,
    isLoadingAlerts,
    isLoadingSolidWaste,
    isLoadingCapa,
    isLoadingCompliance,
    isLoadingIncidents,
    isLoadingRegulatory,
    isLoadingAmd,
    isLoadingAirEmission,
    isLoadingTopsoil,
    isLoadingBiodiversity,
    isLoadingIadl,
    isLoadingProperRkab,
    isLoadingPertekSlo,
    isLoadingReportingCalendar,
    isLoadingSupervisions,
    isLoadingDomesticWastewater,
    isLoadingGhgInventory,
  } = data;

  switch (activeTab) {
    case 'dashboard':
      return (
        <Suspense fallback={<TableSkeleton columns={4} rows={5} />}>
          <ModuleErrorBoundary moduleName="Dashboard Utama">
            <DashboardView
              wastewater={wastewater}
              surfaceWater={surfaceWater}
              rainfall={rainfall}
              nursery={nursery}
              nurseryStockOut={nurseryStockOut}
              guarantees={reclamationGuarantees}
              wasteStocks={wasteStocks}
              solidWaste={solidWaste}
              documents={documents}
              alerts={alerts}
              calendar={calendarEvents}
              environmentalCosts={environmentalCosts}
              standards={standards}
              internalThresholds={internalThresholds}
              solidWasteTargetPct={internalThresholds.solidWasteTargetPct}
              setCurrentTab={setTabAndHash}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'monitoring':
      if (isLoadingWastewater || isLoadingSurfaceWater || isLoadingRainfall) {
        return <ModuleLoadingPanel label="MEMUAT DATA MONITORING LINGKUNGAN..." columns={5} rows={4} />;
      }
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Monitoring Mutu Air & Curah Hujan">
            <MonitoringView
              wastewater={wastewater}
              surfaceWater={surfaceWater}
              rainfall={rainfall}
              userProfile={profile}
              standards={standards}
              internalThresholds={internalThresholds}
              canManageStandards={isSuperintendent(profile)}
              onAddWastewater={handlers.handleAddWastewater}
              onUpdateWastewater={handlers.handleUpdateWastewater}
              onDeleteWastewater={handlers.handleDeleteWastewater}
              onAddSurfaceWater={handlers.handleAddSurfaceWater}
              onUpdateSurfaceWater={handlers.handleUpdateSurfaceWater}
              onDeleteSurfaceWater={handlers.handleDeleteSurfaceWater}
              onAddRainfall={handlers.handleAddRainfall}
              onUpdateRainfall={handlers.handleUpdateRainfall}
              onDeleteRainfall={handlers.handleDeleteRainfall}
              plans={reclamationPlans}
              onLoadOlderWastewater={() => loadOlderData('wastewater')}
              onLoadOlderSurfaceWater={() => loadOlderData('surfacewater')}
              onLoadOlderRainfall={() => loadOlderData('rainfall')}
              hasMoreOlderWastewater={hasMoreOlder.wastewater}
              hasMoreOlderSurfaceWater={hasMoreOlder.surfacewater}
              hasMoreOlderRainfall={hasMoreOlder.rainfall}
              isLoadingOlder={isLoadingOlder}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'reclamation':
      if (isLoadingNursery || isLoadingReclamation) {
        return <ModuleLoadingPanel label="MEMUAT DATA REKLAMASI & NURSERY..." columns={6} rows={4} />;
      }
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Reklamasi Area Tambang & Nursery">
            <ReclamationView
              nursery={nursery}
              nurseryStockOut={nurseryStockOut}
              onAddNurseryStockOut={handlers.handleAddNurseryStockOut}
              onUpdateNurseryStockOut={handlers.handleUpdateNurseryStockOut}
              onDeleteNurseryStockOut={handlers.handleDeleteNurseryStockOut}
              plans={reclamationPlans}
              guarantees={reclamationGuarantees}
              reclamationCriteria={reclamationCriteria}
              reclamationAssessments={reclamationAssessments}
              canManageMaster={isSuperintendent(profile)}
              onAddNursery={handlers.handleAddNursery}
              onUpdateNursery={handlers.handleUpdateNursery}
              onDeleteNursery={handlers.handleDeleteNursery}
              onAddPlan={handlers.handleAddPlan}
              onUpdatePlan={handlers.handleUpdatePlan}
              onDeletePlan={handlers.handleDeletePlan}
              onAddGuarantee={handlers.handleAddGuarantee}
              onUpdateGuarantee={handlers.handleUpdateGuarantee}
              onDeleteGuarantee={handlers.handleDeleteGuarantee}
              canEdit={canPerform(profile, 'reclamation_plans', 'update')}
              canEditGuarantee={canPerform(profile, 'reclamation_guarantees', 'update')}
              canViewGuarantees={canAccessModule(profile, 'reclamation_guarantee', permissionMatrix)}
              canDelete={canPerform(profile, 'reclamation_plans', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
              onOpenGuaranteesModule={() => setTabAndHash('reclamation_guarantee')}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'reclamation_guarantee':
      if (!canAccessModule(profile, 'reclamation_guarantee', permissionMatrix)) {
        return (
          <AccessDeniedPanel message="Modul Jaminan Reklamasi & Pascatambang hanya dapat diakses oleh Environment Superintendent ke atas atau Auditor." />
        );
      }
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Jaminan Reklamasi & Pascatambang">
            <ReclamationGuaranteeView
              guarantees={reclamationGuarantees}
              guaranteeTypes={guaranteeTypes}
              guaranteeObligations={guaranteeObligations}
              isLoading={isLoadingReclamation}
              canEdit={canPerform(profile, 'reclamation_guarantees', 'update')}
              canDelete={canPerform(profile, 'reclamation_guarantees', 'delete')}
              canManageMaster={canPerform(profile, 'guarantee_obligations', 'update')}
              onAddGuarantee={handlers.handleAddGuarantee}
              onUpdateGuarantee={handlers.handleUpdateGuarantee}
              onDeleteGuarantee={handlers.handleDeleteGuarantee}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'waste':
      if (isLoadingWaste) {
        return <ModuleLoadingPanel label="MEMUAT DATA PERSEDIAAN LIMBAH B3..." columns={6} rows={4} />;
      }
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Pengelolaan Limbah Industri B3">
            <WasteB3View
              wasteIn={wasteIn}
              wasteOut={wasteOut}
              wasteStocks={wasteStocks}
              ledger={wasteLedger}
              wasteStorageRules={wasteStorageRules}
              tpsLocations={tpsLocations}
              canManageMaster={isSuperintendent(profile)}
              hasMoreOlder={hasMoreOlder.waste_b3}
              isLoadingOlder={isLoadingOlder}
              onLoadAllHistory={() => loadOlderData('waste_b3')}
              onAddIn={handlers.handleAddWasteIn}
              onUpdateIn={handlers.handleUpdateWasteIn}
              onDeleteIn={handlers.handleDeleteWasteIn}
              onAddOut={handlers.handleAddWasteOut}
              onUpdateOut={handlers.handleUpdateWasteOut}
              onDeleteOut={handlers.handleDeleteWasteOut}
              canEdit={hasWriteAuthority}
              canDelete={canDelete(profile)}
              canOverrideShortfall={isSuperintendent(profile)}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'solid_waste':
      if (isLoadingSolidWaste) {
        return <ModuleLoadingPanel label="MEMUAT REKAMAN DATA PENGOLAHAN SAMPAH..." columns={8} rows={4} />;
      }
      return (
        <Suspense fallback={<TableSkeleton columns={8} rows={5} />}>
          <ModuleErrorBoundary moduleName="Pengolahan Sampah Non-B3 (UU 18/2008 & Permen LHK 19/2021)">
            <SolidWasteView
              solidWasteList={solidWaste}
              onAdd={handlers.handleAddSolidWaste}
              onUpdate={handlers.handleUpdateSolidWaste}
              onDelete={handlers.handleDeleteSolidWaste}
              targetPct={internalThresholds.solidWasteTargetPct}
              hasMoreOlder={hasMoreOlder.solid_waste}
              isLoadingOlder={isLoadingOlder}
              onLoadOlder={() => loadOlderData('solid_waste')}
              canEdit={canPerform(profile, 'solid_waste', 'update')}
              canDelete={canPerform(profile, 'solid_waste', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'executive':
      if (!canAccessModule(profile, 'executive', permissionMatrix)) {
        return (
          <AccessDeniedPanel message="Dashboard Eksekutif hanya dapat diakses oleh Environment Superintendent, Environment Manager, atau Administrator." />
        );
      }
      return (
        <Suspense fallback={<TableSkeleton columns={5} rows={5} />}>
          <ExecutiveDashboardView
            capa={capaFindings}
            compliance={complianceMatrix}
            documents={documents}
            guarantees={reclamationGuarantees}
            incidents={incidents}
            isLoading={isLoadingCapa || isLoadingCompliance || isLoadingDocuments || isLoadingReclamation || isLoadingIncidents}
          />
        </Suspense>
      );

    case 'proper_rkab':
      if (!canAccessModule(profile, 'proper_rkab', permissionMatrix)) {
        return (
          <AccessDeniedPanel message="Modul PROPER & RKAB hanya dapat diakses oleh Environment Superintendent ke atas." />
        );
      }
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Evaluasi PROPER & RKAB">
            <ProperRkabView
              data={properRkab}
              isLoading={isLoadingProperRkab}
              canEdit={isSuperintendent(profile)}
              canDelete={canDelete(profile)}
              properCriteria={properCriteria}
              canManageCriteria={isSuperintendent(profile)}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'amd_treatment':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Pengelolaan Air Asam Tambang (AMD / AAT)">
            <AmdTreatmentView
              data={amdTreatments}
              isLoading={isLoadingAmd}
              canEdit={hasWriteAuthority}
              canDelete={canDelete(profile)}
              hasMoreOlder={hasMoreOlder.amd_treatment}
              isLoadingOlder={isLoadingOlder}
              onLoadOlder={() => loadOlderData('amd_treatment')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'air_emission':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Kualitas Udara, Emisi & Kebisingan">
            <AirEmissionView
              data={airEmissions}
              isLoading={isLoadingAirEmission}
              canEdit={hasWriteAuthority}
              canDelete={canDelete(profile)}
              hasMoreOlder={hasMoreOlder.air_emission}
              isLoadingOlder={isLoadingOlder}
              onLoadOlder={() => loadOlderData('air_emission')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'topsoil_erosion':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Manajemen Topsoil & Pengendalian Erosi">
            <TopsoilErosionView
              data={topsoilErosions}
              isLoading={isLoadingTopsoil}
              canEdit={hasWriteAuthority}
              canDelete={canDelete(profile)}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'biodiversity':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Keanekaragaman Hayati">
            <BiodiversityView
              data={biodiversity}
              isLoading={isLoadingBiodiversity}
              canEdit={hasWriteAuthority}
              canDelete={canDelete(profile)}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'documents':
      if (isLoadingDocuments) {
        return <ModuleLoadingPanel label="MEMUAT DOKUMEN & AGENDA KEPATUHAN..." columns={6} rows={4} />;
      }
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Dokumen Lingkungan & Perizinan">
            <DocumentsView
              documents={documents}
              calendar={calendarEvents}
              onAddDocument={handlers.handleAddDocument}
              onUpdateDocument={handlers.handleUpdateDocument}
              onDeleteDocument={handlers.handleDeleteDocument}
              onAddEvent={handlers.handleAddEvent}
              onUpdateEventStatus={handlers.handleUpdateEventStatus}
              onDeleteEvent={handlers.handleDeleteEvent}
              canEdit={canPerform(profile, 'documents', 'update')}
              canDelete={canPerform(profile, 'documents', 'delete')}
              canEditEvents={canPerform(profile, 'compliance_events', 'update')}
              canDeleteEvents={canPerform(profile, 'compliance_events', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'compliance_matrix':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Matriks Kepatuhan RKL-RPL">
            <ComplianceMatrixView
              data={complianceMatrix}
              isLoading={isLoadingCompliance}
              canCreate={canPerform(profile, 'compliance_matrix', 'create')}
              canEdit={canPerform(profile, 'compliance_matrix', 'update')}
              canEditFull={canPerform(profile, 'compliance_matrix', 'create')}
              canDelete={canPerform(profile, 'compliance_matrix', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'iadl_risk':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Register Aspek & Dampak Lingkungan (IADL)">
            <IadlRiskView
              data={iadlRisks}
              isLoading={isLoadingIadl}
              canEdit={canPerform(profile, 'iadl_risk', 'update')}
              canDelete={canPerform(profile, 'iadl_risk', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'findings':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Temuan Audit & CAPA">
            <CapaView
              findings={capaFindings}
              isLoading={isLoadingCapa}
              userEmail={profile?.email}
              canEdit={canPerform(profile, 'capa', 'update')}
              canDelete={canPerform(profile, 'capa', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'incidents':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Pelaporan Insiden Lingkungan">
            <IncidentView
              incidents={incidents}
              isLoading={isLoadingIncidents}
              canEdit={canPerform(profile, 'incidents', 'update')}
              canDelete={canPerform(profile, 'incidents', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'regulatory_watch':
      if (!canAccessModule(profile, 'regulatory_watch', permissionMatrix)) {
        return (
          <AccessDeniedPanel message="Modul Regulatory Watch hanya dapat diakses oleh Environment Superintendent ke atas." />
        );
      }
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Regulatory Watch">
            <RegulatoryWatchView
              data={regulatory}
              isLoading={isLoadingRegulatory}
              canEdit={canPerform(profile, 'regulatory', 'update')}
              canDelete={canPerform(profile, 'regulatory', 'delete')}
              canSeed={canPerform(profile, 'regulatory', 'create')}
              initialSearch={regulatorySearchSeed}
              onClearInitialSearch={onClearRegulatorySearch}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'pertek_slo':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Register Pertek & SLO">
            <PertekSloView
              data={pertekSlo}
              isLoading={isLoadingPertekSlo}
              canEdit={canPerform(profile, 'pertek_slo', 'update')}
              canDelete={canPerform(profile, 'pertek_slo', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'reporting_calendar':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Kalender Pelaporan Wajib">
            <ReportingCalendarView
              data={reportingCalendar}
              isLoading={isLoadingReportingCalendar}
              canEdit={canPerform(profile, 'reporting_calendar', 'update')}
              canDelete={canPerform(profile, 'reporting_calendar', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'supervision':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Pengawasan Eksternal & Sanksi Administratif">
            <ExternalSupervisionView
              data={externalSupervisions}
              capaFindings={capaFindings}
              isLoading={isLoadingSupervisions}
              canEdit={canPerform(profile, 'external_supervisions', 'update')}
              canDelete={canPerform(profile, 'external_supervisions', 'delete')}
              userEmail={profile?.email}
              onOpenFindings={() => setTabAndHash('findings')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'domestic_wastewater':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Air Limbah Domestik (IPAL Camp & Kantor)">
            <DomesticWastewaterView
              data={domesticWastewater}
              standards={standards}
              internalThresholds={internalThresholds}
              isLoading={isLoadingDomesticWastewater}
              canEdit={hasWriteAuthority}
              canDelete={canDelete(profile)}
              canOpenStandardsMaster={isSuperintendent(profile)}
              onOpenStandardsMaster={() => setTabAndHash('standards_master')}
              hasMoreOlder={hasMoreOlder.domestic_wastewater}
              isLoadingOlder={isLoadingOlder}
              onLoadOlder={() => loadOlderData('domestic_wastewater')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'ghg_inventory':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Inventarisasi Emisi GRK">
            <GhgInventoryView
              factors={ghgFactors}
              activities={ghgActivities}
              gwpSets={gwpSets}
              isLoading={isLoadingGhgInventory}
              canEdit={hasWriteAuthority}
              canManageFactors={isSuperintendent(profile)}
              canDelete={canDelete(profile)}
              hasMoreOlder={hasMoreOlder.ghg_activities}
              isLoadingOlder={isLoadingOlder}
              onLoadOlder={() => loadOlderData('ghg_activities')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'standards_master':
      if (!canAccessModule(profile, 'standards_master', permissionMatrix)) {
        return (
          <AccessDeniedPanel message="Modul Master Baku Mutu & Konfigurasi hanya dapat diakses oleh Environment Superintendent ke atas." />
        );
      }
      return (
        <Suspense fallback={<TableSkeleton columns={5} rows={5} />}>
          <ModuleErrorBoundary moduleName="Master Baku Mutu & Konfigurasi">
            <StandardsMasterView
              standards={standards}
              internalThresholds={internalThresholds}
              wastewater={wastewater}
              surfaceWater={surfaceWater}
              domesticWastewater={domesticWastewater}
              canManage={canPerform(profile, 'standards', 'update')}
              canDelete={canPerform(profile, 'standards', 'delete')}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'reports':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Laporan Terintegrasi AMDAL">
            <ReportsView
              wastewater={wastewater}
              surfaceWater={surfaceWater}
              rainfall={rainfall}
              nursery={nursery}
              nurseryStockOut={nurseryStockOut}
              plans={reclamationPlans}
              wasteIn={wasteIn}
              wasteOut={wasteOut}
              guarantees={reclamationGuarantees}
              documents={documents}
              calendarEvents={calendarEvents}
              environmentalCosts={environmentalCosts}
              solidWaste={solidWaste}
              capaFindings={capaFindings}
              complianceMatrix={complianceMatrix}
              incidents={incidents}
              regulatory={regulatory}
              amdTreatments={amdTreatments}
              airEmissions={airEmissions}
              topsoilErosions={topsoilErosions}
              biodiversity={biodiversity}
              iadlRisks={iadlRisks}
              properRkab={properRkab}
              standards={standards}
              internalThresholds={internalThresholds}
              user={profile}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'evidence':
      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Evidence Hub">
            <EvidenceHub
              wastewater={wastewater}
              user={profile}
              standards={standards}
              internalThresholds={internalThresholds}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'costs':
      if (!canAccessModule(profile, 'costs', permissionMatrix)) {
        return (
          <AccessDeniedPanel message="Modul Biaya Lingkungan hanya dapat diakses oleh Environment Superintendent ke atas." />
        );
      }
      if (isLoadingCosts) {
        return <ModuleLoadingPanel label="MEMUAT DATA ANGGARAN & BIAYA LINGKUNGAN..." columns={4} rows={3} />;
      }
      return (
        <Suspense fallback={<TableSkeleton columns={4} rows={5} />}>
          <ModuleErrorBoundary moduleName="Anggaran Biaya Lingkungan Hidup">
            <EnvironmentalCostsView
              costs={environmentalCosts}
              onAddCost={handlers.handleAddCost}
              onUpdateCost={handlers.handleUpdateCost}
              onDeleteCost={handlers.handleDeleteCost}
              canEdit={canPerform(profile, 'costs', 'update')}
              canDelete={canPerform(profile, 'costs', 'delete')}
              onUnauthorizedAction={showAuthorityWarning}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'notifications':
      if (isLoadingAlerts) {
        return <ModuleLoadingPanel label="MEMUAT NOTIFIKASI SYSTEM..." columns={3} rows={4} />;
      }
      return (
        <Suspense fallback={<TableSkeleton columns={3} rows={4} />}>
          <ModuleErrorBoundary moduleName="Notifikasi & Peringatan Lapangan">
            <NotificationsView
              alerts={alerts}
              onMarkRead={handlers.handleNotificationMarkRead}
              onMarkAllRead={handlers.handleNotificationMarkAllRead}
              onClearAll={handlers.handleNotificationClearAll}
              userEmail={profile?.email}
              canDelete={canPerform(profile, 'notifications', 'delete')}
            />
          </ModuleErrorBoundary>
        </Suspense>
      );

    case 'registration_approval':
    case 'user_management':
    case 'role_management':
    case 'audit_log': {
      if (!canAccessModule(profile, activeTab, permissionMatrix)) {
        return (
          <AccessDeniedPanel
            message={
              activeTab === 'audit_log'
                ? 'Modul Audit Trail Sistem hanya dapat diakses oleh Environment Superintendent ke atas.'
                : 'Modul administrasi ini hanya dapat diakses oleh Environment Manager atau Administrator sistem.'
            }
          />
        );
      }

      const adminTabMap: Record<string, 'approval' | 'users' | 'roles' | 'audit'> = {
        registration_approval: 'approval',
        user_management: 'users',
        role_management: 'roles',
        audit_log: 'audit',
      };

      return (
        <Suspense fallback={<TableSkeleton columns={6} rows={5} />}>
          <ModuleErrorBoundary moduleName="Administrasi Sistem">
            <AdminManagementView initialTab={adminTabMap[activeTab] || 'users'} />
          </ModuleErrorBoundary>
        </Suspense>
      );
    }

    default:
      return <div className="p-8 text-center text-text-hi">Modul tidak ditemukan.</div>;
  }
}
