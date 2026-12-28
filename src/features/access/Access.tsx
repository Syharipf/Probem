import { useEffect, useId, useState } from "react";
import { RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { labels } from "../TeamAccess";
import {
  delegationAt,
  parseAccess,
  temporaryAccess,
  type AccessGrant,
  type AccessPermission,
} from "./accessModel";
import type { StageProps } from "../stage";
import "./access.css";

const time = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

function Delegation({ until }: { until: number | null }) {
  const delegation = delegationAt(until);
  if (delegation.state === "none") return <>No delegated access</>;
  return (
    <>
      {delegation.state === "active"
        ? "Delegated access until "
        : "Delegated access expired "}
      <time dateTime={delegation.at.toISOString()}>
        {time.format(delegation.at)}
      </time>
    </>
  );
}

function Operation({
  permission,
  index,
}: {
  permission: AccessPermission;
  index: number;
}) {
  return (
    <li
      key={permission.action + index}
      className="accessOperation"
      data-allowed={permission.allowed}
    >
      <div className="accessOperationHead">
        <span>
          <strong>{permission.label}</strong>
          <code>{permission.action}</code>
        </span>
        {permission.allowed ? (
          <span className="accessVerdict">
            <ShieldCheck aria-hidden="true" /> Allowed
          </span>
        ) : (
          <span className="accessVerdict">
            <ShieldAlert aria-hidden="true" /> Denied
          </span>
        )}
      </div>
      {permission.reason && (
        <p className="accessReason">
          {permission.allowed ? "Note" : "Reason"}: {permission.reason}
        </p>
      )}
      {!permission.allowed && !permission.reason && (
        <p className="accessReason">
          The workspace server did not provide a denial reason.
        </p>
      )}
    </li>
  );
}

function PermissionList({
  title,
  permissions,
  empty,
}: {
  title: string;
  permissions: AccessPermission[];
  empty: string;
}) {
  const headingId = useId();
  return (
    <section className="accessSection">
      <h2 id={headingId}>
        {title} <small>{permissions.length}</small>
      </h2>
      {permissions.length ? (
        <div className="scrollRegion accessPermissionViewport" role="region" aria-labelledby={headingId} tabIndex={0}>
          <ul className="accessOperations">
            {permissions.map((permission, index) => (
              <Operation
                key={permission.action + index}
                permission={permission}
                index={index}
              />
            ))}
          </ul>
        </div>
      ) : (
        <p className="accessEmpty">{empty}</p>
      )}
    </section>
  );
}

export function Access({
  file,
  temporary,
  busy,
  projectKey,
}: StageProps) {
  const [grant, save] = useState<AccessGrant | undefined>(() =>
    temporary ? temporaryAccess(projectKey) : undefined,
  );
  const [error, fail] = useState("");
  const [loading, loadingState] = useState(!temporary);
  const [attempt, retry] = useState(0);
  const mock = temporary;
  useEffect(() => {
    let live = true;
    fail("");
    if (mock) {
      save(temporaryAccess(projectKey));
      loadingState(false);
      return;
    }
    if (!file) {
      save(undefined);
      fail("Access details need a connected workspace.");
      loadingState(false);
      return;
    }
    loadingState(true);
    file<unknown>("access")
      .then((value) => {
        if (live) save(parseAccess(value));
      })
      .catch((reason) => {
        if (live) {
          save(undefined);
          fail(reason instanceof Error ? reason.message : String(reason));
        }
      })
      .finally(() => {
        if (live) loadingState(false);
      });
    return () => {
      live = false;
    };
  }, [file, mock, projectKey, attempt]);
  const allowed = grant?.permissions.filter((item) => item.allowed) ?? [];
  const denied = grant?.permissions.filter((item) => !item.allowed) ?? [];
  return (
    <section className="execPage accessPage" aria-labelledby="my-access-title">
      <header className="reqHeader">
        <h1 id="my-access-title">
          My Access <small lang="id">Akses Saya</small>
        </h1>
        {!mock && (
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => retry((value) => value + 1)}
          >
            <RefreshCw aria-hidden="true" /> Refresh
          </button>
        )}
      </header>
      <p className="accessIntro">
        Effective grants for this session, read from the workspace server.
      </p>
      {mock && (
        <p className="accessNotice" role="status">
          <b>Mock mode.</b> This temporary workspace shows sample access data.
          It is not read from the server and is not enforced.
        </p>
      )}
      {loading && !grant && <p role="status">Loading access…</p>}
      {error && (
        <div className="accessError" role="alert">
          <p>{error}</p>
          {!mock && (
            <button
              type="button"
              disabled={loading || busy}
              onClick={() => retry((value) => value + 1)}
            >
              Try again
            </button>
          )}
        </div>
      )}
      {grant && (
        <>
          <section className="accessSection" aria-labelledby="access-session">
            <h2 id="access-session">Session</h2>
            <dl className="accessFacts">
              <div>
                <dt>User</dt>
                <dd>{grant.username}</dd>
              </div>
              <div>
                <dt>Active project</dt>
                <dd>{grant.project}</dd>
              </div>
              <div>
                <dt>Roles</dt>
                <dd>{grant.roles.map((role) => labels[role] ?? (role === "personal" ? "Personal" : role)).join(", ") || "No role assigned"}</dd>
              </div>
              <div>
                <dt>Channel</dt>
                <dd>
                  {grant.channel === "desktop"
                    ? "Desktop app"
                    : grant.channel === "web"
                      ? "Web"
                      : grant.channel}
                </dd>
              </div>
              <div>
                <dt>Delegation</dt>
                <dd>
                  <Delegation until={grant.delegatedUntil} />
                </dd>
              </div>
            </dl>
          </section>
          <div className="accessPermissionGrid">
            <PermissionList
              title="Allowed operations"
              permissions={allowed}
              empty="The workspace server did not list any allowed sensitive operations."
            />
            <PermissionList
              title="Denied operations"
              permissions={denied}
              empty="The workspace server did not deny any listed operation."
            />
          </div>
        </>
      )}
    </section>
  );
}
