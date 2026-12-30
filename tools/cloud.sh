#!/usr/bin/env bash
# Один раз, в https://shell.cloud.google.com под учёткой владельца проекта: разрешает кнопке в GitHub выкладывать сервис.
# Ключей не создаёт: Google верит только запуску из этого репозитория, из main и из среды live. Повторный запуск безопасен.
# Забрать доступ: gcloud iam service-accounts disable github-ship@<проект>.iam.gserviceaccount.com
set -euo pipefail
project=gen-lang-client-0436644503 number=1077444871477 repo=1251572087 # the number of axeronisd/MobiCredit on GitHub: unlike the name, nobody else can take it
ship=github-ship@$project.iam.gserviceaccount.com
pool=projects/$number/locations/global/workloadIdentityPools/github
g() { gcloud "$@" --project="$project" --quiet; }

g services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com cloudresourcemanager.googleapis.com

g iam service-accounts describe "$ship" >/dev/null 2>&1 || {
  g iam service-accounts create github-ship --display-name='GitHub: MobileCredit'
  sleep 15 # Google shows a new account to its other services a little later
}
# Hosting, the server's code, its service in Cloud Run, which Google services are on, and that the Finik keys exist (not their contents)
for role in firebasehosting.admin cloudfunctions.developer run.developer serviceusage.serviceUsageConsumer secretmanager.viewer; do
  g projects add-iam-policy-binding "$project" --member="serviceAccount:$ship" --role="roles/$role" --condition=None >/dev/null
done
# The server runs under this account, so who publishes it must be allowed to use it. The second one exists only in older projects
for account in "$number-compute@developer.gserviceaccount.com" "$project@appspot.gserviceaccount.com"; do
  g iam service-accounts describe "$account" >/dev/null 2>&1 || continue
  g iam service-accounts add-iam-policy-binding "$account" --member="serviceAccount:$ship" --role=roles/iam.serviceAccountUser >/dev/null
done

g iam workload-identity-pools describe github --location=global >/dev/null 2>&1 ||
  g iam workload-identity-pools create github --location=global --display-name=GitHub
rule="assertion.repository_id == '$repo' && assertion.ref == 'refs/heads/main' && assertion.environment == 'live'"
action=create-oidc
g iam workload-identity-pools providers describe mobicredit --location=global --workload-identity-pool=github >/dev/null 2>&1 && action=update-oidc
g iam workload-identity-pools providers "$action" mobicredit --location=global --workload-identity-pool=github \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' --attribute-condition="$rule"
g iam service-accounts add-iam-policy-binding "$ship" --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/$pool/attribute.repository_id/$repo" >/dev/null

echo 'Готово: GitHub может выкладывать MobileCredit.'
