// Copyright Epic Games, Inc. All Rights Reserved.
// Minimal fixture for integration tests — not a real compilable UE module.

#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Character.h"
#include "ShooterCharacter.generated.h"

UCLASS(BlueprintType, Blueprintable)
class SHOOTERGAME_API AShooterCharacter : public ACharacter
{
    GENERATED_BODY()

public:
    AShooterCharacter();

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat")
    float Health;

    UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "Combat")
    float MaxHealth;

    UFUNCTION(BlueprintCallable, Category = "Combat")
    void TakeDamage(float DamageAmount);

    UFUNCTION(BlueprintCallable, Category = "Combat")
    bool IsAlive() const;

protected:
    virtual void BeginPlay() override;

private:
    UPROPERTY()
    class USkeletalMeshComponent* WeaponMesh;
};
