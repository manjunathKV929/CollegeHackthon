import { redirect } from "next/navigation";
import { TranscriptView } from "@/components/domain/advanced/transcript-view";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getStudentCoCurricularTranscript,
  getTenantFeatureFlags,
  listMyCertificates,
  type CertificateRecord,
  type CoCurricularTranscript,
} from "@/modules/advanced/service";
import { resolveActiveTenantContext } from "@/modules/authorization/service";

export default async function TranscriptPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to view verified certificates and co-curricular transcripts."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let tenant;
  try {
    tenant = await resolveActiveTenantContext({ supabase, user });
  } catch {
    redirect("/onboarding");
  }

  const flags = await getTenantFeatureFlags({ supabase, collegeId: tenant.collegeId });
  const certificates: CertificateRecord[] = flags.certificates_enabled
    ? await listMyCertificates({ supabase, tenant })
    : [];
  const transcript: CoCurricularTranscript | null = flags.transcript_enabled
    ? await getStudentCoCurricularTranscript({ supabase, tenant })
    : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transcript & Certificates"
        description={`Verified achievements and calendar export for ${tenant.collegeName}.`}
      />
      <TranscriptView
        transcriptEnabled={flags.transcript_enabled}
        certificatesEnabled={flags.certificates_enabled}
        calendarEnabled={flags.calendar_export_enabled}
        transcript={transcript}
        certificates={certificates}
      />
    </div>
  );
}
