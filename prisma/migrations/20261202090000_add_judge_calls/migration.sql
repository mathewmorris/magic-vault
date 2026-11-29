-- Judge Call problem reports from signed-in users.

-- CreateTable
CREATE TABLE "JudgeCall" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "whatHappened" TEXT NOT NULL,
    "expected" TEXT NOT NULL,
    "pageUrl" TEXT NOT NULL,
    "userAgent" TEXT,
    "viewport" TEXT,
    "screenshot" TEXT,
    "screenshotKey" TEXT,
    "issueNumber" INTEGER,
    "issueUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "statusCheckedAt" TIMESTAMP(3),
    "fixedAt" TIMESTAMP(3),
    "fixedSeenAt" TIMESTAMP(3),

    CONSTRAINT "JudgeCall_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "JudgeCall_userId_createdAt_idx" ON "JudgeCall"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "JudgeCall" ADD CONSTRAINT "JudgeCall_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
