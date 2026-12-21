-- CreateEnum
CREATE TYPE "LineUnitBasis" AS ENUM ('FORMAT', 'SINGLE');

-- AlterTable
ALTER TABLE "albaran_lines" ADD COLUMN "unitBasis" "LineUnitBasis";
