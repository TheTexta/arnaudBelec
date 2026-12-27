"use client";
import { PublicSiteFrame } from "@/components/site/PublicSiteFrame";
import { EditorialPage } from "@/components/site/EditorialPage";

export default function JournalError({ reset }: { reset: () => void }) {
  return (
    <PublicSiteFrame>
      <EditorialPage section="journal">
        <div className="editorial-spread">
          <section className="editorial-paper" data-tile="entries">
            <div className="ab-journal-list">
              <h1 className="ab-journal-row">Journal unavailable</h1>
              <button type="button" className="ab-journal-more" onClick={reset}>Try again</button>
            </div>
          </section>
        </div>
      </EditorialPage>
    </PublicSiteFrame>
  );
}
