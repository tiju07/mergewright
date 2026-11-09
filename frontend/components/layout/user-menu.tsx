"use client";

import { useQueryClient } from "@tanstack/react-query";
import { LogIn, LogOut, UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { api, signInUrl } from "@/lib/api/client";
import { useMe } from "@/lib/hooks/use-me";

export function UserMenu({ pathname }: { pathname: string }) {
  const { data, isPending } = useMe();
  const qc = useQueryClient();
  const router = useRouter();
  if (isPending) return <Skeleton className="size-9 rounded-full" />;
  const user = data?.user;
  if (!user) {
    return (
      <Button asChild size="sm" className="size-11 px-0 sm:h-9 sm:w-auto sm:px-3">
        <a href={signInUrl(pathname === "/" || pathname === "" ? "/runs" : pathname)}>
          <LogIn aria-hidden="true" />
          <span className="sr-only sm:not-sr-only">Sign in</span>
        </a>
      </Button>
    );
  }
  const signOut = async () => {
    const { response } = await api.POST("/api/auth/logout");
    if (response.ok) {
      qc.clear();
      router.push("/");
      router.refresh();
    } else toast.error("Couldn't sign out. Try again.");
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 rounded-full sm:size-9"
          aria-label={`Account: ${user.login}`}
        >
          <Avatar className="size-7">
            {user.avatar_url && <AvatarImage src={user.avatar_url} alt="" />}
            <AvatarFallback>
              <UserRound className="size-4" aria-hidden="true" />
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="font-normal">
          Signed in as <span className="font-medium">{user.login}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut}>
          <LogOut aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
