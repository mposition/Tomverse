CREATE TABLE "CodeTaskShare" (
    "userId" TEXT NOT NULL,
    "taskKey" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CodeTaskShare_pkey" PRIMARY KEY ("userId", "taskKey"),
    CONSTRAINT "CodeTaskShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CodeTaskShare_expiry_check" CHECK ("expiresAt" > "createdAt")
);

CREATE UNIQUE INDEX "CodeTaskShare_token_key" ON "CodeTaskShare"("token");
CREATE INDEX "CodeTaskShare_expiresAt_idx" ON "CodeTaskShare"("expiresAt");
