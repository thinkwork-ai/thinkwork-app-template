import { DbAdminPage } from "@agent-native/toolkit/app/db-admin";

export function meta() {
  return [{ title: "Database - ThinkWork App" }];
}

export default function DatabaseRoute() {
  return (
    <div className="p-6">
      <DbAdminPage />
    </div>
  );
}
