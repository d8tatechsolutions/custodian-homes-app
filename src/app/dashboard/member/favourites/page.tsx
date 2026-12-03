"use client";

import { AccountFavourites } from "@/components/favourites/AccountFavourites";
import { memberNav } from "@/config/dashboardNav";

export default function MemberFavouritesPage() {
  return <AccountFavourites roleName="Member" nav={memberNav} />;
}
